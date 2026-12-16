"""Unit tests for Stage 1 FastAPI Video Service."""

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app


class VideoServiceStage1Tests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_health_endpoint(self) -> None:
        res = self.client.get("/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["stage"], "stage_3_ocr_tracking")
        self.assertEqual(body["supported_formats"], ["MP4", "MOV", "AVI"])
        self.assertEqual(body["supported_trackers"], ["bytetrack", "botsort"])
        # Stage 3 OCR capability reporting
        self.assertIn(body["ocr_engine"], ("easyocr", "tesseract", "opencv_digit_fallback"))
        self.assertIn("tesseract_available", body)
        self.assertIn("easyocr_available", body)

    def test_validate_job_rejects_invalid_window(self) -> None:
        res = self.client.post(
            "/api/v1/jobs/validate",
            json={
                "match_id": "m-1",
                "video_path": "missing.mp4",
                "video_duration_sec": 600,
                "start_time_sec": 300,
                "end_time_sec": 120,
                "selected_team": "team_one",
                "analysis_type": "tactical",
            },
        )
        self.assertEqual(res.status_code, 422)

    def test_validate_and_probe_existing_video_stub(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            video_file = Path(tmpdir) / "sample_match.mp4"
            video_file.write_bytes(b"\x00\x00\x00\x18ftypmp42")

            probe = self.client.post(
                "/api/v1/videos/probe",
                json={"file_path": str(video_file)},
            )
            self.assertEqual(probe.status_code, 200)
            self.assertTrue(probe.json()["exists"])
            self.assertEqual(probe.json()["extension"], "MP4")

            job_res = self.client.post(
                "/api/v1/jobs/validate",
                json={
                    "match_id": "m-1",
                    "video_path": str(video_file),
                    "video_duration_sec": 900,
                    "start_time_sec": 60,
                    "end_time_sec": 840,
                    "selected_team": "team_one",
                    "analysis_type": "defensive",
                    "target_scope": "all_players",
                },
            )
            self.assertEqual(job_res.status_code, 200)
            job_data = job_res.json()
            self.assertTrue(job_data["file_verified"])
            self.assertEqual(job_data["window_duration_sec"], 780)


if __name__ == "__main__":
    unittest.main()
