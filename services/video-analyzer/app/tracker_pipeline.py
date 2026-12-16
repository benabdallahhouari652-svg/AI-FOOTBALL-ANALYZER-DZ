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
            "calibrationNote": "الإحداثيات معيارية [0-1] داخل إطار الكاميرا؛ لا يتم ادعاء قياس سرعة (كم/س) أو مسافة (متر) حقيقية بدون معايرة الملعب.",
        }
    finally:
        cap.release()
