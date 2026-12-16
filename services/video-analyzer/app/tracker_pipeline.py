"""Stage 2 Video Processing Pipeline: Time-window extraction, YOLO detection & ByteTrack/BoT-SORT tracking."""

from __future__ import annotations

import os
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Literal, Optional, Protocol, Tuple

import cv2

from app.jersey_ocr import (
    MAX_SAMPLES_PER_TRACK,
    extract_number_roi,
    get_active_engine,
    vote_jersey_number,
)
from app.kit_classifier import (
    bgr_to_hex,
    classify_kit_color,
    extract_torso_dominant_bgr,
    hex_to_bgr,
    should_suppress_grass,
)

TrackerEngine = Literal["bytetrack", "botsort"]


@dataclass
class FrameDetection:
    track_id: Optional[int]
    class_id: int  # 0 = person, 32 = sports ball
    confidence: float
    bbox_xyxy: Tuple[float, float, float, float]


class DetectorTrackerProtocol(Protocol):
    def track_frame(self, frame_bgr: Any, tracker_engine: TrackerEngine) -> List[FrameDetection]:
        ...


class UltralyticsDetectorTracker:
    """Per-job YOLOv8 + ByteTrack/BoT-SORT tracker with isolated tracker state."""

    def __init__(self, model_name: Optional[str] = None, imgsz: Optional[int] = None, conf: Optional[float] = None) -> None:
        self.model_name = model_name or os.getenv("YOLO_MODEL_PATH", "yolov8n.pt")
        # Inference size: 960 by default — at 640 the match ball shrinks to a
        # few pixels and its confidence collapses below any usable threshold.
        if imgsz is None:
            try:
                imgsz = int(os.getenv("YOLO_IMGSZ", "960"))
            except ValueError:
                imgsz = 960
        self.imgsz = imgsz
        # Detection confidence threshold (env-tunable; default = ultralytics 0.25).
        # Lower values (e.g. 0.15) improve recall for small objects like the ball.
        if conf is None:
            try:
                conf = float(os.getenv("YOLO_CONF", "0.25"))
            except ValueError:
                conf = 0.25
        self.conf = conf
        self._model: Any = None
        self._tracker: Any = None
        self._tracker_engine_name: Optional[str] = None

    def _get_model(self) -> Any:
        if self._model is None:
            from ultralytics import YOLO  # type: ignore

            self._model = YOLO(self.model_name)
        return self._model

    def _get_tracker(self, tracker_engine: str) -> Any:
        """Service-managed persistent tracker (config/tuned, isolated per job)."""
        if self._tracker is not None and self._tracker_engine_name == tracker_engine:
            return self._tracker
        from types import SimpleNamespace

        cfg_path = Path(__file__).resolve().parent.parent / "config" / f"{tracker_engine}.yaml"
        if cfg_path.exists():
            import yaml

            cfg = yaml.safe_load(cfg_path.read_text()) or {}
        elif tracker_engine == "botsort":
            cfg = {
                "tracker_type": "botsort",
                "track_high_thresh": 0.5,
                "track_low_thresh": 0.1,
                "new_track_thresh": 0.6,
                "track_buffer": 30,
                "match_thresh": 0.8,
                "fuse_score": True,
                "gmc_mode": "sparseOptFlow",
                "proximity_thresh": 0.5,
                "appearance_thresh": 0.25,
                "model": None,
            }
        else:
            cfg = {
                "tracker_type": "bytetrack",
                "track_high_thresh": 0.5,
                "track_low_thresh": 0.1,
                "new_track_thresh": 0.6,
                "track_buffer": 30,
                "match_thresh": 0.8,
                "fuse_score": True,
            }
        tracker: Any = None
        try:
            if tracker_engine == "botsort":
                from ultralytics.trackers.bot_sort import BOTSORT  # type: ignore

                tracker = BOTSORT(SimpleNamespace(**cfg))
            else:
                from ultralytics.trackers.byte_tracker import BYTETracker  # type: ignore

                tracker = BYTETracker(SimpleNamespace(**cfg))
        except Exception:
            tracker = None
        if tracker is None:
            # Safe fallback: ByteTrack with stock defaults.
            from ultralytics.trackers.byte_tracker import BYTETracker  # type: ignore

            tracker = BYTETracker(
                SimpleNamespace(
                    tracker_type="bytetrack",
                    track_high_thresh=0.5,
                    track_low_thresh=0.1,
                    new_track_thresh=0.6,
                    track_buffer=30,
                    match_thresh=0.8,
                    fuse_score=True,
                )
            )
            tracker_engine = "bytetrack"
        self._tracker = tracker
        self._tracker_engine_name = tracker_engine
        return tracker

    def track_frame(self, frame_bgr: Any, tracker_engine: TrackerEngine) -> List[FrameDetection]:
        model = self._get_model()
        results = model.predict(frame_bgr, classes=[0, 32], conf=self.conf, imgsz=self.imgsz, verbose=False)
        detections: List[FrameDetection] = []
        if not results:
            return detections

        result = results[0]
        boxes = result.boxes
        if boxes is None or len(boxes) == 0:
            return detections

        xyxy_list = boxes.xyxy.cpu().tolist()
        cls_list = boxes.cls.cpu().tolist()
        conf_list = boxes.conf.cpu().tolist()

        # Persons: stable IDs from the service-managed tracker. Ultralytics'
        # model.track() only emits *activated* tracks — a fast ball can never
        # pass the activation IoU gate — so we run the tracker ourselves and
        # keep person rows from it (IDs for Stage 3/4), while the ball comes
        # from RAW detections (Stage 2 only needs ball presence/points).
        tracker_rows: Any = None
        try:
            tracker = self._get_tracker(str(tracker_engine))
            tracker_rows = tracker.update(boxes.cpu().numpy(), result.orig_img)
        except Exception:
            tracker_rows = None

        if tracker_rows is not None and len(tracker_rows):
            for row in tracker_rows:
                # row layout: [x1, y1, x2, y2, track_id, score, cls, det_idx]
                if int(row[6]) != 0:
                    continue
                detections.append(
                    FrameDetection(
                        track_id=int(row[4]),
                        class_id=0,
                        confidence=float(row[5]),
                        bbox_xyxy=(float(row[0]), float(row[1]), float(row[2]), float(row[3])),
                    )
                )

        for xyxy, cls_val, conf_val in zip(xyxy_list, cls_list, conf_list):
            if int(cls_val) != 32:
                continue
            detections.append(
                FrameDetection(
                    track_id=None,
                    class_id=32,
                    confidence=float(conf_val),
                    bbox_xyxy=(float(xyxy[0]), float(xyxy[1]), float(xyxy[2]), float(xyxy[3])),
                )
            )
        return detections


@dataclass
class TrackAccumulator:
    track_id: int
    frames_seen: int = 0
    first_seen_sec: float = 0.0
    last_seen_sec: float = 0.0
    team_votes: Dict[str, float] = field(
        default_factory=lambda: {"team_one": 0.0, "team_two": 0.0, "uncertain": 0.0}
    )
    confidence_sum: float = 0.0
    bgr_samples: List[Tuple[int, int, int]] = field(default_factory=list)
    normalized_points: List[Dict[str, float]] = field(default_factory=list)
    best_frame_filename: Optional[str] = None
    best_confidence: float = -1.0
    number_crops: List[Any] = field(default_factory=list)


def _format_mmss(seconds: float) -> str:
    sec = max(0, int(seconds))
    h = sec // 3600
    m = (sec % 3600) // 60
    s = sec % 60
    if h > 0:
        return f"{h:02d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def _draw_annotated_frame(
    frame_bgr: Any,
    timestamp_sec: float,
    player_overlays: List[Dict[str, Any]],
    ball_bbox: Optional[Tuple[float, float, float, float]],
    team_one_hex: str,
    team_two_hex: str,
    team_one_name: str,
    team_two_name: str,
) -> Any:
    canvas = frame_bgr.copy()
    h, w = canvas.shape[:2]

    t1_bgr = hex_to_bgr(team_one_hex)
    t2_bgr = hex_to_bgr(team_two_hex)
    uncertain_bgr = (0, 191, 255)  # Amber

    for item in player_overlays:
        x1, y1, x2, y2 = (int(v) for v in item["bbox"])
        team = item["team_side"]
        conf = item["confidence"]
        tid = item["track_id"]
        color = t1_bgr if team == "team_one" else t2_bgr if team == "team_two" else uncertain_bgr
        cv2.rectangle(canvas, (x1, y1), (x2, y2), color, 2)
        tag = f"#{tid}" if tid is not None else "P"
        label = f"{tag} {int(conf * 100)}%"
        cv2.putText(
            canvas,
            label,
            (x1, max(18, y1 - 6)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            color,
            2,
            cv2.LINE_AA,
        )

    if ball_bbox is not None:
        bx1, by1, bx2, by2 = (int(v) for v in ball_bbox)
        cx = (bx1 + bx2) // 2
        cy = (by1 + by2) // 2
        radius = max(8, max(bx2 - bx1, by2 - by1) // 2)
        cv2.circle(canvas, (cx, cy), radius, (0, 255, 255), 2)
        cv2.putText(
            canvas,
            "BALL",
            (cx - 16, max(18, cy - radius - 6)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.45,
            (0, 255, 255),
            2,
            cv2.LINE_AA,
        )

    # Top timestamp HUD bar preserving original match timestamp
    cv2.rectangle(canvas, (0, 0), (w, 34), (10, 17, 23), -1)
    hud_text = (
        f"MATCH TIME {_format_mmss(timestamp_sec)} | "
        f"T1:{sum(1 for p in player_overlays if p['team_side'] == 'team_one')} "
        f"T2:{sum(1 for p in player_overlays if p['team_side'] == 'team_two')} "
        f"Uncertain:{sum(1 for p in player_overlays if p['team_side'] == 'uncertain')} | "
        f"Ball:{'YES' if ball_bbox else 'NO'}"
    )
    cv2.putText(
        canvas,
        hud_text,
        (12, 23),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.55,
        (16, 185, 129),
        2,
        cv2.LINE_AA,
    )
    return canvas


def run_stage2_tracking(
    *,
    video_path: Path,
    output_frames_dir: Path,
    start_time_sec: float,
    end_time_sec: float,
    team_one_name: str,
    team_one_color: str,
    team_one_secondary_color: str,
    team_two_name: str,
    team_two_color: str,
    team_two_secondary_color: str,
    tracker_engine: TrackerEngine = "bytetrack",
    sample_fps: float = 2.0,
    max_keyframes: int = 12,
    detector: Optional[DetectorTrackerProtocol] = None,
    progress_callback: Optional[Callable[[int, str], None]] = None,
    cancel_event: Optional[threading.Event] = None,
) -> Dict[str, Any]:
    """Processes video frames strictly inside [start_time_sec, end_time_sec] and returns verifiable tracking data."""
    if not video_path.exists() or not video_path.is_file():
        raise FileNotFoundError(f"Video file not found: {video_path}")

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Unable to open video stream via OpenCV: {video_path}")

    try:
        native_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if native_fps <= 0.0 or native_fps > 240.0:
            native_fps = 25.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        duration_sec = (total_frames / native_fps) if total_frames > 0 else end_time_sec

        clamped_start = max(0.0, float(start_time_sec))
        clamped_end = min(float(end_time_sec), duration_sec if duration_sec > 0 else float(end_time_sec))
        if clamped_end <= clamped_start:
            raise ValueError("Selected end_time_sec must exceed start_time_sec within video bounds.")

        effective_sample_fps = max(0.5, min(float(sample_fps), native_fps))
        frame_step = max(1, int(round(native_fps / effective_sample_fps)))

        start_frame_idx = int(round(clamped_start * native_fps))
        end_frame_idx = int(round(clamped_end * native_fps))
        if total_frames > 0:
            end_frame_idx = min(end_frame_idx, total_frames - 1)

        cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame_idx)

        output_frames_dir.mkdir(parents=True, exist_ok=True)
        active_detector = detector or UltralyticsDetectorTracker()
        suppress_grass = should_suppress_grass(team_one_color, team_two_color)
        ocr_engine = get_active_engine()

        total_span_frames = max(1, end_frame_idx - start_frame_idx)
        estimated_samples = max(1, total_span_frames // frame_step + 1)
        keyframe_stride = max(1, estimated_samples // max(1, max_keyframes))

        tracks: Dict[int, TrackAccumulator] = {}
        ball_points: List[Dict[str, Any]] = []
        keyframes: List[Dict[str, Any]] = []
        # Per-frame snapshots (normalized bboxes) feeding the visual annotation
        # engine: overlay boxes, trails, arrows and pressure maps on the video.
        frame_snapshots: List[Dict[str, Any]] = []
        frames_processed = 0
        ball_frames = 0
        synthetic_fallback_id = -1

        current_frame_idx = start_frame_idx
        while current_frame_idx <= end_frame_idx:
            if cancel_event and cancel_event.is_set():
                raise InterruptedError("تم إلغاء مهمة المعالجة من قبل المستخدم.")

            ok, frame = cap.read()
            if not ok or frame is None:
                break

            match_timestamp_sec = round(current_frame_idx / native_fps, 3)
            # Enforce strict time-window boundary
            if match_timestamp_sec < clamped_start - 0.1:
                current_frame_idx += 1
                continue
            if match_timestamp_sec > clamped_end + 0.1:
                break

            if (current_frame_idx - start_frame_idx) % frame_step == 0:
                detections = active_detector.track_frame(frame, tracker_engine)
                fh, fw = frame.shape[:2]
                player_overlays: List[Dict[str, Any]] = []
                best_ball: Optional[FrameDetection] = None

                for det in detections:
                    if det.class_id == 32:  # sports ball
                        if best_ball is None or det.confidence > best_ball.confidence:
                            best_ball = det
                        continue

                    if det.class_id != 0:  # person
                        continue

                    x1, y1, x2, y2 = det.bbox_xyxy
                    box_h = max(0.0, y2 - y1)
                    if box_h < fh * 0.03:
                        continue  # ignore tiny distant crowd noise

                    tid = det.track_id
                    if tid is None:
                        tid = synthetic_fallback_id
                        synthetic_fallback_id -= 1

                    torso_bgr = extract_torso_dominant_bgr(
                        frame, det.bbox_xyxy, suppress_pitch_green=suppress_grass
                    )
                    team_vote, kit_conf = classify_kit_color(
                        torso_bgr,
                        team_one_color,
                        team_two_color,
                        team_one_secondary_color,
                        team_two_secondary_color,
                    )

                    acc = tracks.get(tid)
                    if acc is None:
                        acc = TrackAccumulator(
                            track_id=tid,
                            first_seen_sec=match_timestamp_sec,
                            last_seen_sec=match_timestamp_sec,
                        )
                        tracks[tid] = acc

                    acc.frames_seen += 1
                    acc.last_seen_sec = match_timestamp_sec
                    acc.team_votes[team_vote] += max(0.2, kit_conf)
                    acc.confidence_sum += kit_conf
                    if torso_bgr is not None:
                        acc.bgr_samples.append(torso_bgr)

                    # Stage 3: collect upper-torso crops for jersey-number OCR voting
                    if (
                        len(acc.number_crops) < MAX_SAMPLES_PER_TRACK
                        and acc.frames_seen % 2 == 1
                    ):
                        number_roi = extract_number_roi(frame, det.bbox_xyxy)
                        if number_roi is not None:
                            acc.number_crops.append(number_roi)

                    cx_norm = round(min(1.0, max(0.0, ((x1 + x2) * 0.5) / max(1, fw))), 4)
                    cy_norm = round(min(1.0, max(0.0, y2 / max(1, fh))), 4)
                    if len(acc.normalized_points) < 120:
                        acc.normalized_points.append(
                            {"t": match_timestamp_sec, "x": cx_norm, "y": cy_norm}
                        )

                    player_overlays.append(
                        {
                            "track_id": tid,
                            "bbox": det.bbox_xyxy,
                            "team_side": team_vote,
                            "confidence": kit_conf,
                        }
                    )

                if best_ball is not None:
                    ball_frames += 1
                    bx1, by1, bx2, by2 = best_ball.bbox_xyxy
                    ball_points.append(
                        {
                            "t": match_timestamp_sec,
                            "x": round(min(1.0, max(0.0, ((bx1 + bx2) * 0.5) / max(1, fw))), 4),
                            "y": round(min(1.0, max(0.0, ((by1 + by2) * 0.5) / max(1, fh))), 4),
                            "confidence": round(best_ball.confidence, 3),
                        }
                    )

                # Snapshot for the visual engine (normalized [0-1] bboxes).
                # p rows: [trackId, x1, y1, x2, y2, kitConfidence]; b: ball bbox + conf.
                if len(frame_snapshots) < 600:
                    snap_players: List[List[Any]] = []
                    for item in player_overlays:
                        sx1, sy1, sx2, sy2 = item["bbox"]
                        snap_players.append(
                            [
                                item["track_id"],
                                round(sx1 / max(1, fw), 4),
                                round(sy1 / max(1, fh), 4),
                                round(sx2 / max(1, fw), 4),
                                round(sy2 / max(1, fh), 4),
                                round(item["confidence"], 3),
                            ]
                        )
                    snap_ball: Optional[List[Any]] = None
                    if best_ball is not None:
                        cbx1, cby1, cbx2, cby2 = best_ball.bbox_xyxy
                        snap_ball = [
                            round(cbx1 / max(1, fw), 4),
                            round(cby1 / max(1, fh), 4),
                            round(cbx2 / max(1, fw), 4),
                            round(cby2 / max(1, fh), 4),
                            round(best_ball.confidence, 3),
                        ]
                    frame_snapshots.append(
                        {"t": match_timestamp_sec, "p": snap_players, "b": snap_ball}
                    )

                should_save_keyframe = (
                    len(keyframes) < max_keyframes
                    and (
                        frames_processed == 0
                        or frames_processed % keyframe_stride == 0
                        or (best_ball is not None and len(keyframes) < 3)
                    )
                )
                if should_save_keyframe:
                    fname = f"frame_{frames_processed:05d}_{int(match_timestamp_sec)}s.jpg"
                    annotated = _draw_annotated_frame(
                        frame,
                        match_timestamp_sec,
                        player_overlays,
                        best_ball.bbox_xyxy if best_ball else None,
                        team_one_color,
                        team_two_color,
                        team_one_name,
                        team_two_name,
                    )
                    cv2.imwrite(str(output_frames_dir / fname), annotated, [cv2.IMWRITE_JPEG_QUALITY, 82])
                    keyframes.append(
                        {
                            "filename": fname,
                            "timestampSec": match_timestamp_sec,
                            "timestampLabel": _format_mmss(match_timestamp_sec),
                            "playersCount": len(player_overlays),
                            "ballDetected": best_ball is not None,
                        }
                    )
                    for item in player_overlays:
                        t_acc = tracks.get(item["track_id"])
                        if t_acc and item["confidence"] > t_acc.best_confidence:
                            t_acc.best_confidence = item["confidence"]
                            t_acc.best_frame_filename = fname

                frames_processed += 1
                if progress_callback:
                    pct = min(
                        98,
                        max(1, int(((current_frame_idx - start_frame_idx) / total_span_frames) * 95)),
                    )
                    progress_callback(
                        pct,
                        f"جارٍ تحليل الإطار عند التوقيت {_format_mmss(match_timestamp_sec)} ({frames_processed} لقطة)...",
                    )

            current_frame_idx += 1

        # Aggregate final track records (filtering transient single-frame noise if long run)
        min_frames_threshold = 2 if frames_processed >= 6 else 1
        final_tracks: List[Dict[str, Any]] = []
        t1_count = 0
        t2_count = 0
        uncertain_count = 0

        for acc in sorted(tracks.values(), key=lambda x: x.frames_seen, reverse=True):
            if acc.track_id < 0 or acc.frames_seen < min_frames_threshold:
                continue

            winning_team = max(acc.team_votes.items(), key=lambda kv: kv[1])[0]
            total_vote_weight = sum(acc.team_votes.values()) or 1.0
            vote_ratio = acc.team_votes[winning_team] / total_vote_weight
            avg_kit_conf = acc.confidence_sum / max(1, acc.frames_seen)
            final_conf = round(min(0.99, 0.5 * avg_kit_conf + 0.5 * vote_ratio), 3)

            if final_conf < 0.48:
                winning_team = "uncertain"

            if winning_team == "team_one":
                t1_count += 1
            elif winning_team == "team_two":
                t2_count += 1
            else:
                uncertain_count += 1

            avg_hex = "#64748b"
            if acc.bgr_samples:
                b_avg = sum(s[0] for s in acc.bgr_samples) // len(acc.bgr_samples)
                g_avg = sum(s[1] for s in acc.bgr_samples) // len(acc.bgr_samples)
                r_avg = sum(s[2] for s in acc.bgr_samples) // len(acc.bgr_samples)
                avg_hex = bgr_to_hex((b_avg, g_avg, r_avg))

            # Stage 3: evidence-based jersey number reading (never guessed)
            jersey_ocr = vote_jersey_number(acc.number_crops, engine=ocr_engine)
            if acc.number_crops:
                crop_name = f"ocr_track_{acc.track_id}.jpg"
                try:
                    cv2.imwrite(
                        str(output_frames_dir / crop_name),
                        acc.number_crops[0],
                        [cv2.IMWRITE_JPEG_QUALITY, 88],
                    )
                    jersey_ocr["cropFilename"] = crop_name
                except Exception:
                    jersey_ocr["cropFilename"] = None
            else:
                jersey_ocr["cropFilename"] = None

            final_tracks.append(
                {
                    "trackId": acc.track_id,
                    "teamSide": winning_team,
                    "teamConfidence": final_conf,
                    "avgJerseyHex": avg_hex,
                    "framesSeen": acc.frames_seen,
                    "firstSeenSec": acc.first_seen_sec,
                    "lastSeenSec": acc.last_seen_sec,
                    "samplePoints": acc.normalized_points,
                    "bestFrameFilename": acc.best_frame_filename,
                    "jerseyOcr": jersey_ocr,
                }
            )

        # Stage 3: consolidated log of uncertain cases requiring coach review
        uncertain_cases: List[Dict[str, Any]] = []
        for trk in final_tracks:
            reasons: List[str] = []
            if trk["teamSide"] == "uncertain":
                reasons.append("team_unclassified")
            ocr_state = (trk.get("jerseyOcr") or {}).get("state", "unavailable")
            if ocr_state != "read":
                reasons.append(f"ocr_{ocr_state}")
            if reasons:
                uncertain_cases.append(
                    {
                        "trackId": trk["trackId"],
                        "reasons": reasons,
                        "teamSide": trk["teamSide"],
                        "jerseyOcrState": ocr_state,
                    }
                )

        ball_rate = round((ball_frames / frames_processed), 3) if frames_processed > 0 else 0.0

        return {
            "trackerEngine": tracker_engine,
            "modelName": "yolov8n",
            "ocrEngine": ocr_engine,
            "sampleFps": effective_sample_fps,
            "videoResolution": {"width": width, "height": height, "nativeFps": round(native_fps, 2)},
            "windowStartSec": clamped_start,
            "windowEndSec": clamped_end,
            "framesProcessed": frames_processed,
            "totalPlayerTracks": len(final_tracks),
            "teamOneTracks": t1_count,
            "teamTwoTracks": t2_count,
            "uncertainTracks": uncertain_count,
            "ballDetectionsCount": ball_frames,
            "ballDetectionRate": ball_rate,
            "keyframes": keyframes,
            "tracks": final_tracks,
            "uncertainCases": uncertain_cases,
            "ballPoints": ball_points[:240],
            "frameSnapshots": frame_snapshots[:600],
            "calibrationNote": "الإحداثيات معيارية [0-1] داخل إطار الكاميرا؛ لا يتم ادعاء قياس سرعة (كم/س) أو مسافة (متر) حقيقية بدون معايرة الملعب.",
        }
    finally:
        cap.release()


# ============================================================================
# Stage 6: annotated video export (the "analyzed copy").
# The ORIGINAL file is never modified — this writes a separate MP4 with the
# same overlay semantics as the web canvas (observed vs interpolated styles).
# cv2.putText cannot shape Arabic, so on-video text is ASCII-only (T1/T2,
# timestamps); full Arabic names remain in the web overlay & reports.
# ============================================================================


def _hex_to_bgr(hex_color: str) -> Tuple[int, int, int]:
    h = (hex_color or "").lstrip("#")
    if len(h) != 6:
        return (60, 60, 60)
    try:
        r = int(h[0:2], 16)
        g = int(h[2:4], 16)
        b = int(h[4:6], 16)
        return (b, g, r)
    except ValueError:
        return (60, 60, 60)


def _lerp4(a: List[float], b: List[float], k: float) -> List[float]:
    return [a[i] + (b[i] - a[i]) * k for i in range(4)]


def render_annotated_video(
    *,
    video_path: Path,
    result: Dict[str, Any],
    out_path: Path,
    team_one_name: str,
    team_one_color: str,
    team_two_name: str,
    team_two_color: str,
    jersey_overrides: Optional[Dict[int, int]] = None,
    progress_callback: Optional[Callable[[int], None]] = None,
) -> Dict[str, Any]:
    """Render the analyzed-window MP4 with boxes, IDs, jerseys, ball, trails, arrows."""
    snaps: List[Dict[str, Any]] = sorted(result.get("frameSnapshots") or [], key=lambda s: s["t"])
    if not snaps:
        raise ValueError("لا توجد لقطات إطارية (frameSnapshots) — أعد تشغيل المعالجة أولاً.")

    tracks_meta: Dict[int, Dict[str, Any]] = {}
    for t in result.get("tracks") or []:
        tracks_meta[int(t["trackId"])] = t
    overrides = jersey_overrides or {}

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Unable to open video: {video_path}")
    try:
        native_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if native_fps <= 0.0 or native_fps > 240.0:
            native_fps = 25.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        if width <= 0 or height <= 0:
            raise RuntimeError("Invalid video dimensions.")

        win_start = float(result.get("windowStartSec") or snaps[0]["t"])
        win_end = float(result.get("windowEndSec") or snaps[-1]["t"])
        start_idx = int(round(win_start * native_fps))
        end_idx = int(round(win_end * native_fps))
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        if total_frames > 0:
            end_idx = min(end_idx, total_frames - 1)
        span = max(1, end_idx - start_idx)

        out_path.parent.mkdir(parents=True, exist_ok=True)
        writer = cv2.VideoWriter(
            str(out_path), cv2.VideoWriter_fourcc(*"mp4v"), native_fps, (width, height)
        )
        if not writer.isOpened():
            raise RuntimeError("تعذر تهيئة كاتب الفيديو (mp4v).")

        t1_bgr = _hex_to_bgr(team_one_color)
        t2_bgr = _hex_to_bgr(team_two_color)
        unc_bgr = (100, 116, 130)
        ball_bgr = (21, 202, 250)  # yellow-ish BGR
        arrow_bgr = (255, 191, 56)  # sky-ish BGR
        cap.set(cv2.CAP_PROP_POS_FRAMES, start_idx)
        snap_ts = [float(s["t"]) for s in snaps]
        idx = 0  # pointer: last snapshot with t <= frame time
        rendered = 0

        for frame_idx in range(start_idx, end_idx + 1):
            ok, frame = cap.read()
            if not ok or frame is None:
                break
            t = frame_idx / native_fps
            while idx + 1 < len(snaps) and snap_ts[idx + 1] <= t:
                idx += 1

            # --- interpolated snapshot state ---
            i0 = idx
            i1 = min(idx + 1, len(snaps) - 1)
            span_t = snap_ts[i1] - snap_ts[i0]
            k = max(0.0, min(1.0, (t - snap_ts[i0]) / span_t)) if span_t > 0 else 0.0
            observed = abs(t - snap_ts[i0]) <= 0.08 or abs(t - snap_ts[i1]) <= 0.08

            s0, s1 = snaps[i0], snaps[i1]
            by0 = {int(r[0]): r for r in s0.get("p", [])}
            by1 = {int(r[0]): r for r in s1.get("p", [])}

            # trails (observed centers within trailing 2s)
            trail_pts: Dict[int, List[Tuple[float, float]]] = {}
            for j in range(0, i1 + 1):
                if snap_ts[j] < t - 2.0:
                    continue
                for r in snaps[j].get("p", []):
                    cx = (r[1] + r[3]) / 2.0
                    cy = (r[2] + r[4]) / 2.0
                    trail_pts.setdefault(int(r[0]), []).append((cx, cy))

            # trails + arrows first (under boxes)
            for tid, pts in trail_pts.items():
                if len(pts) < 2:
                    continue
                meta = tracks_meta.get(tid, {})
                team = meta.get("teamSide", "uncertain")
                color = t1_bgr if team == "team_one" else t2_bgr if team == "team_two" else unc_bgr
                px = [(int(x * width), int(y * height)) for x, y in pts]
                for a, b in zip(px[:-1], px[1:]):
                    cv2.line(frame, a, b, color, 2, cv2.LINE_AA)
                for p in px:
                    cv2.circle(frame, p, 3, color, -1, cv2.LINE_AA)
                ax, ay = px[-2]
                bx, by = px[-1]
                if abs(bx - ax) + abs(by - ay) >= max(4, int(width * 0.008)):
                    cv2.arrowedLine(frame, (ax, ay), (bx, by), arrow_bgr, 2, cv2.LINE_AA, tipLength=0.35)

            # player boxes + label chips
            active_ids = set(by0.keys()) | set(by1.keys())
            for tid in active_ids:
                r0 = by0.get(tid)
                r1 = by1.get(tid)
                src = r0 or r1
                if r0 and r1:
                    box = _lerp4(r0[1:5], r1[1:5], k)
                    kit_conf = r0[5] + (r1[5] - r0[5]) * k
                else:
                    box = list(src[1:5])
                    kit_conf = float(src[5])
                meta = tracks_meta.get(tid, {})
                team = meta.get("teamSide", "uncertain")
                color = t1_bgr if team == "team_one" else t2_bgr if team == "team_two" else unc_bgr
                x1, y1, x2, y2 = [int(v * (width if i % 2 == 0 else height)) for i, v in enumerate(box)]
                thickness = 3 if observed else 2
                if observed:
                    cv2.rectangle(frame, (x1, y1), (x2, y2), color, thickness)
                else:  # interpolated → dashed illusion via segments
                    dash = 10
                    for x in range(x1, x2, dash * 2):
                        cv2.line(frame, (x, y1), (min(x + dash, x2), y1), color, thickness)
                        cv2.line(frame, (x, y2), (min(x + dash, x2), y2), color, thickness)
                    for y in range(y1, y2, dash * 2):
                        cv2.line(frame, (x1, y), (x1, min(y + dash, y2)), color, thickness)
                        cv2.line(frame, (x2, y), (x2, min(y + dash, y2)), color, thickness)

                # jersey: coach override > OCR read > track id
                jersey = overrides.get(int(tid))
                src_label = "LINK" if jersey is not None else None
                if jersey is None:
                    ocr = meta.get("jerseyOcr") or {}
                    if ocr.get("state") == "read" and ocr.get("number") is not None:
                        jersey = int(ocr["number"])
                        src_label = f"OCR{int(round(float(ocr.get('confidence') or 0) * 100))}"
                if jersey is not None:
                    label = f"#{jersey}" + (f" {src_label}" if src_label else "")
                else:
                    label = f"#{tid}"
                team_tag = "T1" if team == "team_one" else "T2" if team == "team_two" else "T?"
                sub = f"{team_tag} {int(round(kit_conf * 100))}%"
                (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 2)
                (sw, sh), _ = cv2.getTextSize(sub, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
                chip_y = max(0, y1 - th - 14)
                cv2.rectangle(frame, (x1, chip_y), (x1 + tw + 10, chip_y + th + 8), color, -1)
                cv2.putText(frame, label, (x1 + 5, chip_y + th + 1), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (15, 23, 42), 2, cv2.LINE_AA)
                cv2.rectangle(frame, (x1, chip_y + th + 8), (x1 + sw + 10, chip_y + th + 8 + sh + 6), (42, 23, 15), -1)
                cv2.putText(frame, sub, (x1 + 5, chip_y + th + 8 + sh + 3), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (248, 250, 252), 1, cv2.LINE_AA)

            # ball
            b0, b1 = s0.get("b"), s1.get("b")
            if b0 or b1:
                if b0 and b1:
                    bb = _lerp4(b0[:4], b1[:4], k)
                    bconf = b0[4] + (b1[4] - b0[4]) * k
                else:
                    bb = list((b0 or b1)[:4])
                    bconf = float((b0 or b1)[4])
                bx1, by1_, bx2, by2 = [int(v * (width if i % 2 == 0 else height)) for i, v in enumerate(bb)]
                cx, cy = (bx1 + bx2) // 2, (by1_ + by2) // 2
                radius = max(8, max(bx2 - bx1, by2 - by1_) // 2)
                cv2.circle(frame, (cx, cy), radius, ball_bgr, 2, cv2.LINE_AA)
                cv2.putText(
                    frame, f"BALL {int(round(bconf * 100))}%", (cx + radius + 4, cy + 4),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (18, 231, 254), 1, cv2.LINE_AA,
                )

            # ASCII HUD (cv2 cannot shape Arabic)
            hud = (
                f"MATCH {_format_mmss(t)} | T1:{sum(1 for r in by0.values() if tracks_meta.get(int(r[0]), {}).get('teamSide') == 'team_one')}"
                f" T2:{sum(1 for r in by0.values() if tracks_meta.get(int(r[0]), {}).get('teamSide') == 'team_two')}"
                f" | {'OBSERVED' if observed else 'INTERP'} | ANALYZED COPY"
            )
            cv2.rectangle(frame, (0, 0), (width, 30), (23, 17, 10), -1)
            cv2.putText(frame, hud, (10, 21), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (235, 231, 110), 1, cv2.LINE_AA)

            writer.write(frame)
            rendered += 1
            if progress_callback and rendered % 10 == 0:
                progress_callback(int(rendered / span * 100))

        writer.release()
        if rendered == 0:
            raise RuntimeError("لم تُرسم أي إطارات (نافذة زمنية فارغة؟).")
        if progress_callback:
            progress_callback(100)
        return {
            "outputPath": str(out_path),
            "framesRendered": rendered,
            "windowStartSec": win_start,
            "windowEndSec": win_end,
        }
    finally:
        cap.release()
