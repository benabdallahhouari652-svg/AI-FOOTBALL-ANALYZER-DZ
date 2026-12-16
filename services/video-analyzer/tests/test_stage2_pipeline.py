"""Stage 2 unit & integration tests: kit classifier, time-windowed tracking pipeline, and API."""

import tempfile
import unittest
from pathlib import Path
from typing import Any, List

import cv2
import numpy as np

from app.kit_classifier import (
    classify_kit_color,
    extract_torso_dominant_bgr,
    should_suppress_grass,
)
from app.tracker_pipeline import FrameDetection, TrackerEngine, run_stage2_tracking


class SyntheticBoxDetector:
    """Deterministic detector for testing Stage 2 OpenCV time slicing and kit classification."""

    def track_frame(self, frame_bgr: Any, tracker_engine: TrackerEngine) -> List[FrameDetection]:
        # Matches the synthetic players drawn in _create_synthetic_match_video:
        # Track 1: Green player on left [80..130, 100..220]
        # Track 2: Red player on right [420..470, 100..220]
        # Track 3: Yellow referee in middle [260..310, 100..220]
        # Ball: White/Yellow circle [300..320, 280..300]
        return [
            FrameDetection(track_id=1, class_id=0, confidence=0.92, bbox_xyxy=(80, 100, 130, 220)),
            FrameDetection(track_id=2, class_id=0, confidence=0.90, bbox_xyxy=(420, 100, 470, 220)),
            FrameDetection(track_id=3, class_id=0, confidence=0.88, bbox_xyxy=(260, 100, 310, 220)),
            FrameDetection(track_id=None, class_id=32, confidence=0.81, bbox_xyxy=(300, 280, 320, 300)),
        ]


def _create_synthetic_match_video(path: Path, fps: int = 10, seconds: int = 4) -> None:
    writer = cv2.VideoWriter(
        str(path),
        cv2.VideoWriter_fourcc(*"mp4v"),
        float(fps),
        (640, 360),
    )
    assert writer.isOpened(), "Failed to create synthetic MP4 video"
    for _ in range(fps * seconds):
        # Pitch green background (BGR: 45, 130, 50)
        frame = np.full((360, 640, 3), (45, 130, 50), dtype=np.uint8)
        # Team 1 emerald jersey (#10b981 -> BGR 129, 185, 16)
        cv2.rectangle(frame, (80, 100), (130, 220), (129, 185, 16), -1)
        # Team 2 red jersey (#ef4444 -> BGR 68, 68, 239)
        cv2.rectangle(frame, (420, 100), (470, 220), (68, 68, 239), -1)
        # Referee bright blue/purple distinct from emerald & red (#3b82f6 -> BGR 246, 130, 59)
        cv2.rectangle(frame, (260, 100), (310, 220), (246, 130, 59), -1)
        # Ball
        cv2.circle(frame, (310, 290), 9, (255, 255, 255), -1)
        writer.write(frame)
    writer.release()


class Stage2PipelineTests(unittest.TestCase):
    def test_kit_classifier_handles_green_and_uncertain_kits(self) -> None:
        self.assertFalse(should_suppress_grass("#10b981", "#ef4444"))
        self.assertTrue(should_suppress_grass("#ffffff", "#ef4444"))

        team1, conf1 = classify_kit_color((129, 185, 16), "#10b981", "#ef4444")
        self.assertEqual(team1, "team_one")
        self.assertGreater(conf1, 0.7)

        team2, conf2 = classify_kit_color((68, 68, 239), "#10b981", "#ef4444")
        self.assertEqual(team2, "team_two")
        self.assertGreater(conf2, 0.7)

        # Distinct referee kit (cyan/blue) should be classified uncertain
        ref_team, _ = classify_kit_color((246, 130, 59), "#10b981", "#ef4444")
        self.assertEqual(ref_team, "uncertain")

        # Extract torso ROI
        img = np.full((200, 200, 3), (68, 68, 239), dtype=np.uint8)
        bgr = extract_torso_dominant_bgr(img, (20, 20, 120, 180), suppress_pitch_green=True)
        self.assertIsNotNone(bgr)

    def test_stage2_tracking_respects_time_window_and_saves_keyframes(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            video_path = tmp / "synthetic_match.mp4"
            frames_dir = tmp / "frames"
            _create_synthetic_match_video(video_path, fps=10, seconds=4)

            result = run_stage2_tracking(
                video_path=video_path,
                output_frames_dir=frames_dir,
                start_time_sec=1.0,
                end_time_sec=3.0,
                team_one_name="الأخضر",
                team_one_color="#10b981",
                team_one_secondary_color="#ffffff",
                team_two_name="الأحمر",
                team_two_color="#ef4444",
                team_two_secondary_color="#111827",
                tracker_engine="bytetrack",
                sample_fps=5.0,
                max_keyframes=6,
                detector=SyntheticBoxDetector(),
            )

            self.assertGreaterEqual(result["framesProcessed"], 5)
            self.assertEqual(result["teamOneTracks"], 1)
            self.assertEqual(result["teamTwoTracks"], 1)
            self.assertEqual(result["uncertainTracks"], 1)
            self.assertGreater(result["ballDetectionsCount"], 0)
            self.assertGreater(len(result["keyframes"]), 0)

            # Stage 6: per-frame snapshots (normalized bboxes) for the visual engine
            snaps = result.get("frameSnapshots") or []
            self.assertGreater(len(snaps), 0)
            first = snaps[0]
            self.assertIn("t", first)
            self.assertGreaterEqual(len(first["p"]), 2)  # at least the two players
            for row in first["p"]:
                self.assertEqual(len(row), 6)  # [tid, x1, y1, x2, y2, kitConf]
                for v in row[1:5]:
                    self.assertGreaterEqual(v, 0.0)
                    self.assertLessEqual(v, 1.0)
            self.assertIsNotNone(first["b"])
            self.assertEqual(len(first["b"]), 5)  # [x1, y1, x2, y2, ballConf]

            for trk in result["tracks"]:
                self.assertGreaterEqual(trk["firstSeenSec"], 1.0)
                self.assertLessEqual(trk["lastSeenSec"], 3.0)

            for kf in result["keyframes"]:
                self.assertTrue((frames_dir / kf["filename"]).exists())


if __name__ == "__main__":
    unittest.main()
