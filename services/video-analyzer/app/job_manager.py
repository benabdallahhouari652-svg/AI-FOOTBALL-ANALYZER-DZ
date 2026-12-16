"""Background job queue & persistence for Stage 2 video processing."""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Literal, Optional

from app.tracker_pipeline import TrackerEngine, run_stage2_tracking

JobStateStatus = Literal["queued_worker", "processing", "completed", "failed", "cancelled"]


class Stage2JobManager:
    def __init__(self, state_db_path: Path, frames_root: Path) -> None:
        self.state_db_path = state_db_path
        self.frames_root = frames_root
        self.frames_root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._cancel_events: Dict[str, threading.Event] = {}
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="stage2-cv")
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.state_db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS cv_jobs (
                  job_id TEXT PRIMARY KEY,
                  match_id TEXT NOT NULL,
                  status TEXT NOT NULL,
                  progress INTEGER NOT NULL DEFAULT 0,
                  stage_note TEXT NOT NULL DEFAULT '',
                  tracker_engine TEXT NOT NULL,
                  sample_fps REAL NOT NULL,
                  start_time_sec REAL NOT NULL,
                  end_time_sec REAL NOT NULL,
                  error_message TEXT,
                  result_json TEXT,
                  created_at TEXT NOT NULL,
                  updated_at TEXT NOT NULL
                )
                """
            )
            conn.commit()

    def _update_job(
        self,
        job_id: str,
        *,
        status: Optional[JobStateStatus] = None,
        progress: Optional[int] = None,
        stage_note: Optional[str] = None,
        error_message: Optional[str] = None,
        result: Optional[Dict[str, Any]] = None,
    ) -> None:
        now = datetime.now(timezone.utc).isoformat()
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT * FROM cv_jobs WHERE job_id = ?", (job_id,)).fetchone()
            if not row:
                return
            conn.execute(
                """
                UPDATE cv_jobs
                SET status = ?, progress = ?, stage_note = ?, error_message = ?, result_json = ?, updated_at = ?
                WHERE job_id = ?
                """,
                (
                    status if status is not None else row["status"],
                    progress if progress is not None else row["progress"],
                    stage_note if stage_note is not None else row["stage_note"],
                    error_message if error_message is not None else row["error_message"],
                    json.dumps(result, ensure_ascii=False) if result is not None else row["result_json"],
                    now,
                    job_id,
                ),
            )
            conn.commit()

    def submit_job(
        self,
        *,
        match_id: str,
        video_path: str,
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
    ) -> Dict[str, Any]:
        job_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc).isoformat()
        cancel_event = threading.Event()

        with self._lock:
            self._cancel_events[job_id] = cancel_event
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO cv_jobs (
                      job_id, match_id, status, progress, stage_note,
                      tracker_engine, sample_fps, start_time_sec, end_time_sec,
                      error_message, result_json, created_at, updated_at
                    ) VALUES (?, ?, 'queued_worker', 0, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
                    """,
                    (
                        job_id,
                        match_id,
                        "في قائمة الانتظار: جاري تهيئة معالجة OpenCV وYOLO...",
                        tracker_engine,
                        sample_fps,
                        start_time_sec,
                        end_time_sec,
                        now,
                        now,
                    ),
                )
                conn.commit()

        def _worker() -> None:
            try:
                if cancel_event.is_set():
                    self._update_job(
                        job_id,
                        status="cancelled",
                        stage_note="تم إلغاء المهمة قبل البدء.",
                    )
                    return

                self._update_job(
                    job_id,
                    status="processing",
                    progress=2,
                    stage_note="جاري تحميل نموذج YOLO وتجهيز المقطع الزمني...",
                )

                frames_dir = self.frames_root / job_id
                result = run_stage2_tracking(
                    video_path=Path(video_path),
                    output_frames_dir=frames_dir,
                    start_time_sec=start_time_sec,
                    end_time_sec=end_time_sec,
                    team_one_name=team_one_name,
                    team_one_color=team_one_color,
                    team_one_secondary_color=team_one_secondary_color,
                    team_two_name=team_two_name,
                    team_two_color=team_two_color,
                    team_two_secondary_color=team_two_secondary_color,
                    tracker_engine=tracker_engine,
                    sample_fps=sample_fps,
                    cancel_event=cancel_event,
                    progress_callback=lambda pct, note: self._update_job(
                        job_id, progress=pct, stage_note=note
                    ),
                )

                self._update_job(
                    job_id,
                    status="completed",
                    progress=100,
                    stage_note=f"اكتمل اكتشاف وتتبع اللاعبين ({result['totalPlayerTracks']} مسار، {result['framesProcessed']} إطار).",
                    result=result,
                )
            except InterruptedError as exc:
                self._update_job(
                    job_id,
                    status="cancelled",
                    stage_note=str(exc),
                )
            except Exception as exc:
                self._update_job(
                    job_id,
                    status="failed",
                    error_message=str(exc),
                    stage_note="تعذّر إكمال معالجة الفيديو.",
                )
            finally:
                with self._lock:
                    self._cancel_events.pop(job_id, None)

        self._executor.submit(_worker)
        record = self.get_job(job_id)
        if not record:
            raise RuntimeError("Failed to register Stage 2 job")
        return record

    def cancel_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            ev = self._cancel_events.get(job_id)
            if ev is not None:
                ev.set()
        existing = self.get_job(job_id)
        if not existing:
            return None
        if existing["status"] in ("queued_worker", "processing"):
            self._update_job(
                job_id,
                status="cancelled",
                stage_note="تم إرسال إشارة الإلغاء للمهمة.",
            )
        return self.get_job(job_id)

    def get_job(self, job_id: str) -> Optional[Dict[str, Any]]:
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM cv_jobs WHERE job_id = ?", (job_id,)).fetchone()
        if not row:
            return None
        return {
            "job_id": row["job_id"],
            "match_id": row["match_id"],
            "status": row["status"],
            "progress": row["progress"],
            "stage_note": row["stage_note"],
            "tracker_engine": row["tracker_engine"],
            "sample_fps": row["sample_fps"],
            "start_time_sec": row["start_time_sec"],
            "end_time_sec": row["end_time_sec"],
            "error_message": row["error_message"],
            "result": json.loads(row["result_json"]) if row["result_json"] else None,
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def resolve_frame_path(self, job_id: str, filename: str) -> Path:
        safe_job = Path(job_id).name
        safe_file = Path(filename).name
        if safe_job != job_id or safe_file != filename or not safe_file.endswith(".jpg"):
            raise ValueError("Invalid frame path")
        target = (self.frames_root / safe_job / safe_file).resolve()
        root = self.frames_root.resolve()
        if not str(target).startswith(str(root)):
            raise ValueError("Unauthorized frame path")
        return target
