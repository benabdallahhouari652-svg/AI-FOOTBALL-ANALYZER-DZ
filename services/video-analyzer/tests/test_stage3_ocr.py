"""Stage 3 tests: jersey-number OCR voting, ROI extraction, and pipeline integration."""

import tempfile
import unittest
from pathlib import Path
from typing import Any, List
from unittest import mock

import cv2
import numpy as np

from app.jersey_ocr import (
    STATE_FAILED,
    STATE_READ,
    STATE_UNAVAILABLE,
    STATE_UNCERTAIN,
    _read_with_opencv_fallback,
    extract_number_roi,
    get_active_engine,
    vote_jersey_number,
)
from app.tracker_pipeline import FrameDetection, TrackerEngine, run_stage2_tracking


def _render_number_crop(text: str) -> np.ndarray:
    """Renders a shirt-number style crop: white digits on a dark jersey patch."""
    img = np.full((72, 96, 3), (30, 30, 160), dtype=np.uint8)
    cv2.putText(
        img, text, (14, 56), cv2.FONT_HERSHEY_SIMPLEX, 1.4, (255, 255, 255), 3, cv2.LINE_AA
    )
    return img


class JerseyOcrVotingTests(unittest.TestCase):
    def test_extract_number_roi_returns_upper_torso_band(self) -> None:
        frame = np.zeros((360, 640, 3), dtype=np.uint8)
        roi = extract_number_roi(frame, (100.0, 50.0, 160.0, 250.0))
        self.assertIsNotNone(roi)
        assert roi is not None
        # Band must sit inside the upper half of the box, not the full box
        self.assertLess(roi.shape[0], 200)
        # Too-small boxes are rejected (no reliable OCR evidence)
        self.assertIsNone(extract_number_roi(frame, (10.0, 10.0, 40.0, 30.0)))

    def test_voting_reads_consistent_number(self) -> None:
        crops = [_render_number_crop("10") for _ in range(4)]

        def fake_read(crop: np.ndarray) -> List[tuple]:
            return [("10", 0.91)]

        with mock.patch("app.jersey_ocr.read_number_from_crop", side_effect=fake_read):
            result = vote_jersey_number(crops, engine="fake")
        self.assertEqual(result["state"], STATE_READ)
        self.assertEqual(result["number"], 10)
        self.assertGreaterEqual(result["confidence"], 0.55)
        self.assertEqual(result["readSamples"], 4)

    def test_voting_marks_disagreement_as_uncertain(self) -> None:
        crops = [np.zeros((40, 40, 3), dtype=np.uint8) for _ in range(4)]
        answers = [("7", 0.6), ("1", 0.6), ("7", 0.6), ("4", 0.6)]
        it = iter(answers)

        with mock.patch(
            "app.jersey_ocr.read_number_from_crop", side_effect=lambda c: [next(it)]
        ):
            result = vote_jersey_number(crops, engine="fake")
        # No clear majority -> must NOT be reported as a confident read
        self.assertIn(result["state"], (STATE_UNCERTAIN, STATE_FAILED))

    def test_no_backend_reports_unavailable(self) -> None:
        result = vote_jersey_number([np.zeros((40, 40, 3), dtype=np.uint8)], engine="unavailable")
        self.assertEqual(result["state"], STATE_UNAVAILABLE)
        self.assertIsNone(result["number"])

    def test_no_readable_samples_reports_failed(self) -> None:
        crops = [np.zeros((40, 40, 3), dtype=np.uint8) for _ in range(2)]
        with mock.patch("app.jersey_ocr.read_number_from_crop", return_value=[]):
            result = vote_jersey_number(crops, engine="fake")
        self.assertEqual(result["state"], STATE_FAILED)
        self.assertEqual(result["readSamples"], 0)

    def test_opencv_fallback_reads_rendered_digit(self) -> None:
        candidates = _read_with_opencv_fallback(_render_number_crop("7"))
        values = [c[0] for c in candidates]
        self.assertIn("7", values)

    def test_active_engine_is_reported(self) -> None:
        engine = get_active_engine()
        self.assertIn(engine, ("easyocr", "tesseract", "opencv_digit_fallback"))


class SyntheticBoxDetector:
    """Deterministic detector matching the synthetic players in the fixture video."""

    def track_frame(self, frame_bgr: Any, tracker_engine: TrackerEngine) -> List[FrameDetection]:
        return [
            FrameDetection(track_id=1, class_id=0, confidence=0.92, bbox_xyxy=(80, 100, 130, 220)),
            FrameDetection(track_id=2, class_id=0, confidence=0.90, bbox_xyxy=(420, 100, 470, 220)),
            FrameDetection(track_id=None, class_id=32, confidence=0.81, bbox_xyxy=(300, 280, 320, 300)),
        ]


def _create_video_with_numbers(path: Path, fps: int = 10, seconds: int = 3) -> None:
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), float(fps), (640, 360))
    assert writer.isOpened()
    for _ in range(fps * seconds):
        frame = np.full((360, 640, 3), (45, 130, 50), dtype=np.uint8)
        cv2.rectangle(frame, (80, 100), (130, 220), (129, 185, 16), -1)
        cv2.rectangle(frame, (420, 100), (470, 220), (68, 68, 239), -1)
        # Jersey numbers inside the upper-torso ROI of each player box
        cv2.putText(frame, "10", (88, 155), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2, cv2.LINE_AA)
        cv2.putText(frame, "7", (437, 155), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2, cv2.LINE_AA)
        cv2.circle(frame, (310, 290), 9, (255, 255, 255), -1)
        writer.write(frame)
    writer.release()


class Stage3PipelineIntegrationTests(unittest.TestCase):
    def test_pipeline_emits_jersey_ocr_and_uncertain_cases(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            video_path = tmp / "match.mp4"
            frames_dir = tmp / "frames"
            _create_video_with_numbers(video_path)

            # Force a deterministic fake OCR backend through the pipeline
            def fake_read(crop: np.ndarray) -> List[tuple]:
                # Distinguish teams by jersey hue inside the crop (green vs red)
                mean_b, mean_g, mean_r = crop.reshape(-1, 3).mean(axis=0)
                if mean_g > mean_r:
                    return [("10", 0.9)]
                return [("7", 0.9)]

            with mock.patch(
                "app.jersey_ocr.read_number_from_crop", side_effect=fake_read
            ):
                result = run_stage2_tracking(
                    video_path=video_path,
                    output_frames_dir=frames_dir,
                    start_time_sec=0.5,
                    end_time_sec=2.5,
                    team_one_name="الأخضر",
                    team_one_color="#10b981",
                    team_one_secondary_color="#ffffff",
                    team_two_name="الأحمر",
                    team_two_color="#ef4444",
                    team_two_secondary_color="#111827",
                    tracker_engine="bytetrack",
                    sample_fps=5.0,
                    detector=SyntheticBoxDetector(),
                )

            self.assertIn("ocrEngine", result)
            self.assertIn("uncertainCases", result)
            self.assertIsInstance(result["uncertainCases"], list)
            self.assertGreaterEqual(len(result["tracks"]), 2)

            for trk in result["tracks"]:
                self.assertIn("jerseyOcr", trk)
                ocr = trk["jerseyOcr"]
                self.assertIn(
                    ocr["state"], (STATE_READ, STATE_UNCERTAIN, STATE_FAILED, STATE_UNAVAILABLE)
                )
                if ocr["state"] == STATE_READ:
                    self.assertIsNotNone(ocr["number"])
                    self.assertTrue(0 <= int(ocr["number"]) <= 99)

            read_states = [t["jerseyOcr"]["state"] for t in result["tracks"]]
            self.assertIn(STATE_READ, read_states)


if __name__ == "__main__":
    unittest.main()
