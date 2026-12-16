"""FastAPI Video Processing Microservice (Stages 1 & 2).

Stage 1: Health diagnostics, video probing, and time-window validation.
Stage 2: Async background OpenCV + YOLOv8 + ByteTrack/BoT-SORT detection & tracking,
         kit color classification with confidence scores, and annotated keyframe evidence.
"""

from __future__ import annotations

import importlib.util
import os
import shutil
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Literal, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, model_validator

from app.job_manager import Stage2JobManager
from app.jersey_ocr import get_active_engine, tesseract_available
from app.tracker_pipeline import render_annotated_video

ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi"}

SERVICE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = SERVICE_DIR.parent.parent
FRAMES_ROOT = Path(
    os.getenv("STAGE2_FRAMES_DIR", str(PROJECT_ROOT / "storage" / "frames"))
)
STATE_DB_PATH = Path(
    os.getenv("STAGE2_STATE_DB", str(SERVICE_DIR / "jobs_state.db"))
)

job_manager = Stage2JobManager(state_db_path=STATE_DB_PATH, frames_root=FRAMES_ROOT)

app = FastAPI(
    title="AI Football Analyzer DZ - Video Service",
    version="0.3.0",
    description="FastAPI microservice for video probing, YOLO player/ball detection, ByteTrack/BoT-SORT tracking, and kit classification.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _has_module(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


class CapabilitiesResponse(BaseModel):
    stage: str
    service: str
    status: str
    ffmpeg_available: bool
    opencv_available: bool
    yolo_available: bool
    easyocr_available: bool
    tesseract_available: bool
    ocr_engine: str
    supported_formats: list[str]
    supported_trackers: list[str]
    timestamp: str


class JobValidationRequest(BaseModel):
    match_id: str = Field(..., min_length=1)
    video_path: str = Field(..., min_length=1)
    video_duration_sec: float = Field(..., gt=0)
    start_time_sec: float = Field(..., ge=0)
    end_time_sec: float = Field(..., gt=0)
    selected_team: Literal["team_one", "team_two"]
    analysis_type: Literal[
        "comprehensive",
        "defensive",
        "offensive",
        "tactical",
        "goalkeeper",
        "individual",
    ]
    target_scope: Literal["all_players", "single_player"] = "all_players"
    target_player_label: Optional[str] = ""

    @model_validator(mode="after")
    def validate_time_window(self) -> "JobValidationRequest":
        if self.end_time_sec <= self.start_time_sec:
            raise ValueError("end_time_sec must be strictly greater than start_time_sec")
        if self.end_time_sec > self.video_duration_sec + 0.5:
            raise ValueError("end_time_sec cannot exceed total video duration")
        return self


class JobRecord(BaseModel):
    job_id: str
    match_id: str
    status: Literal["queued_stage1", "ready_for_stage2"]
    start_time_sec: float
    end_time_sec: float
    window_duration_sec: float
    selected_team: str
    analysis_type: str
    file_verified: bool
    created_at: str
    note: str


class Stage2RunRequest(BaseModel):
    match_id: str = Field(..., min_length=1)
    video_path: str = Field(..., min_length=1)
    start_time_sec: float = Field(..., ge=0)
    end_time_sec: float = Field(..., gt=0)
    team_one_name: str = Field(default="الفريق الأول")
    team_one_color: str = Field(default="#10b981")
    team_one_secondary_color: str = Field(default="#ffffff")
    team_two_name: str = Field(default="الفريق الثاني")
    team_two_color: str = Field(default="#ef4444")
    team_two_secondary_color: str = Field(default="#111827")
    tracker_engine: Literal["bytetrack", "botsort"] = "bytetrack"
    sample_fps: float = Field(default=2.0, ge=0.5, le=10.0)

    @model_validator(mode="after")
    def validate_window(self) -> "Stage2RunRequest":
        if self.end_time_sec <= self.start_time_sec:
            raise ValueError("end_time_sec must be strictly greater than start_time_sec")
        return self


class VideoProbeRequest(BaseModel):
    file_path: str = Field(..., min_length=1)


class VideoProbeResponse(BaseModel):
    exists: bool
    filename: str
    extension: str
    size_bytes: int
    supported_format: bool
    duration_sec: Optional[float] = None
    width: Optional[int] = None
    height: Optional[int] = None
    fps: Optional[float] = None
    probe_source: str


_STAGE1_JOBS: dict[str, JobRecord] = {}


@app.get("/health", response_model=CapabilitiesResponse)
def health_check() -> CapabilitiesResponse:
    return CapabilitiesResponse(
        stage="stage_3_ocr_tracking",
        service="ai-football-analyzer-dz-video-service",
        status="ok",
        ffmpeg_available=shutil.which("ffmpeg") is not None,
        opencv_available=_has_module("cv2"),
        yolo_available=_has_module("ultralytics"),
        easyocr_available=_has_module("easyocr"),
        tesseract_available=tesseract_available(),
        ocr_engine=get_active_engine(),
        supported_formats=["MP4", "MOV", "AVI"],
        supported_trackers=["bytetrack", "botsort"],
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


@app.post("/api/v1/videos/probe", response_model=VideoProbeResponse)
def probe_video(payload: VideoProbeRequest) -> VideoProbeResponse:
    target = Path(payload.file_path)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Video file not found on disk")

    ext = target.suffix.lower()
    size_bytes = target.stat().st_size
    supported = ext in ALLOWED_VIDEO_EXTENSIONS

    duration_sec: Optional[float] = None
    width: Optional[int] = None
    height: Optional[int] = None
    fps: Optional[float] = None
    probe_source = "filesystem_stat_only"

    if _has_module("cv2"):
        import cv2  # type: ignore

        cap = cv2.VideoCapture(str(target))
        if cap.isOpened():
            frame_count = cap.get(cv2.CAP_PROP_FRAME_COUNT)
            raw_fps = cap.get(cv2.CAP_PROP_FPS)
            raw_w = cap.get(cv2.CAP_PROP_FRAME_WIDTH)
            raw_h = cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
            if raw_fps and raw_fps > 0:
                fps = round(float(raw_fps), 3)
                if frame_count and frame_count > 0:
                    duration_sec = round(float(frame_count / raw_fps), 3)
            if raw_w and raw_w > 0:
                width = int(raw_w)
            if raw_h and raw_h > 0:
                height = int(raw_h)
            probe_source = "opencv"
        cap.release()

    return VideoProbeResponse(
        exists=True,
        filename=target.name,
        extension=ext.lstrip(".").upper(),
        size_bytes=size_bytes,
        supported_format=supported,
        duration_sec=duration_sec,
        width=width,
        height=height,
        fps=fps,
        probe_source=probe_source,
    )


@app.post("/api/v1/jobs/validate", response_model=JobRecord)
def validate_and_register_job(payload: JobValidationRequest) -> JobRecord:
    target = Path(payload.video_path)
    file_verified = (
        target.exists()
        and target.is_file()
        and target.suffix.lower() in ALLOWED_VIDEO_EXTENSIONS
    )

    job_id = str(uuid.uuid4())
    cv_ready = _has_module("cv2") and _has_module("ultralytics")
    status: Literal["queued_stage1", "ready_for_stage2"] = (
        "ready_for_stage2" if cv_ready and file_verified else "queued_stage1"
    )
    note = (
        "تم التحقق من النطاق الزمني والملف. جاهز لتشغيل الكشف والتتبع (YOLO + ByteTrack)."
        if file_verified and cv_ready
        else "تم التحقق من النطاق الزمني وحفظ الطلب."
    )

    record = JobRecord(
        job_id=job_id,
        match_id=payload.match_id,
        status=status,
        start_time_sec=round(payload.start_time_sec, 3),
        end_time_sec=round(payload.end_time_sec, 3),
        window_duration_sec=round(payload.end_time_sec - payload.start_time_sec, 3),
        selected_team=payload.selected_team,
        analysis_type=payload.analysis_type,
        file_verified=file_verified,
        created_at=datetime.now(timezone.utc).isoformat(),
        note=note,
    )
    _STAGE1_JOBS[job_id] = record
    return record


@app.post("/api/v1/jobs/run")
def run_stage2_job(payload: Stage2RunRequest) -> Dict[str, Any]:
    target = Path(payload.video_path)
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Video file not found on disk")
    if target.suffix.lower() not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Unsupported video extension")
    if not (_has_module("cv2") and _has_module("ultralytics")):
        raise HTTPException(
            status_code=503,
            detail="OpenCV or Ultralytics YOLO is not installed in this environment",
        )

    return job_manager.submit_job(
        match_id=payload.match_id,
        video_path=str(target),
        start_time_sec=payload.start_time_sec,
        end_time_sec=payload.end_time_sec,
        team_one_name=payload.team_one_name,
        team_one_color=payload.team_one_color,
        team_one_secondary_color=payload.team_one_secondary_color,
        team_two_name=payload.team_two_name,
        team_two_color=payload.team_two_color,
        team_two_secondary_color=payload.team_two_secondary_color,
        tracker_engine=payload.tracker_engine,
        sample_fps=payload.sample_fps,
    )


@app.post("/api/v1/jobs/{job_id}/cancel")
def cancel_stage2_job(job_id: str) -> Dict[str, Any]:
    updated = job_manager.cancel_job(job_id)
    if not updated:
        raise HTTPException(status_code=404, detail="Stage 2 job not found")
    return updated


@app.get("/api/v1/jobs/{job_id}")
def get_job(job_id: str) -> Any:
    cv_record = job_manager.get_job(job_id)
    if cv_record:
        return cv_record
    s1_record = _STAGE1_JOBS.get(job_id)
    if s1_record:
        return s1_record
    raise HTTPException(status_code=404, detail="Analysis job not found")


@app.get("/api/v1/jobs/{job_id}/frames/{filename}")
def get_job_frame(job_id: str, filename: str) -> FileResponse:
    try:
        frame_path = job_manager.resolve_frame_path(job_id, filename)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid frame identifier")
    if not frame_path.exists() or not frame_path.is_file():
        raise HTTPException(status_code=404, detail="Frame image not found")
    return FileResponse(path=str(frame_path), media_type="image/jpeg")


# ============================================================================
# Stage 6: annotated video export (the "analyzed copy"; original never touched)
# ============================================================================
ANNOTATED_ROOT = Path(
    os.getenv("STAGE2_ANNOTATED_DIR", str(PROJECT_ROOT / "storage" / "annotated"))
)
_annotated_states: Dict[str, Dict[str, Any]] = {}
_annotated_lock = threading.Lock()


class RenderAnnotatedRequest(BaseModel):
    video_path: str = Field(..., min_length=1)
    team_one_name: str = Field(default="T1")
    team_one_color: str = Field(default="#10b981")
    team_two_name: str = Field(default="T2")
    team_two_color: str = Field(default="#ef4444")
    jersey_overrides: Dict[str, int] = Field(default_factory=dict)


@app.post("/api/v1/jobs/{job_id}/render-annotated")
def start_render_annotated(job_id: str, payload: RenderAnnotatedRequest) -> Dict[str, Any]:
    record = job_manager.get_job(job_id)
    if not record or record.get("status") != "completed" or not record.get("result"):
        raise HTTPException(
            status_code=409,
            detail="المهمة غير مكتملة — لا توجد نتائج تتبّع صالحة للتصدير.",
        )
    with _annotated_lock:
        state = _annotated_states.get(job_id)
        if state and state.get("status") in ("running", "ready"):
            return {"jobId": job_id, **state}
        _annotated_states[job_id] = {"status": "running", "progress": 0, "error": None}

    video_path = Path(payload.video_path)
    if not video_path.exists():
        with _annotated_lock:
            _annotated_states[job_id] = {
                "status": "failed",
                "progress": 0,
                "error": "ملف الفيديو غير موجود على القرص.",
            }
        raise HTTPException(status_code=404, detail="Video file not found on disk")

    out_path = ANNOTATED_ROOT / f"{job_id}.mp4"
    try:
        overrides = {int(k): int(v) for k, v in (payload.jersey_overrides or {}).items()}
    except (TypeError, ValueError):
        overrides = {}

    def _worker() -> None:
        try:

            def _cb(pct: int) -> None:
                with _annotated_lock:
                    if job_id in _annotated_states:
                        _annotated_states[job_id]["progress"] = int(pct)

            render_annotated_video(
                video_path=video_path,
                result=record["result"],
                out_path=out_path,
                team_one_name=payload.team_one_name,
                team_one_color=payload.team_one_color,
                team_two_name=payload.team_two_name,
                team_two_color=payload.team_two_color,
                jersey_overrides=overrides,
                progress_callback=_cb,
            )
            with _annotated_lock:
                _annotated_states[job_id] = {"status": "ready", "progress": 100, "error": None}
        except Exception as exc:  # noqa: BLE001 — surfaced to the UI verbatim
            with _annotated_lock:
                _annotated_states[job_id] = {
                    "status": "failed",
                    "progress": 0,
                    "error": str(exc),
                }

    threading.Thread(target=_worker, daemon=True).start()
    return {"jobId": job_id, "status": "running", "progress": 0}


@app.get("/api/v1/jobs/{job_id}/annotated")
def get_annotated_status(job_id: str) -> Dict[str, Any]:
    with _annotated_lock:
        state = _annotated_states.get(job_id)
    if not state:
        raise HTTPException(status_code=404, detail="لم يبدأ تصدير النسخة المعلّمة بعد.")
    return {"jobId": job_id, **state}


@app.get("/api/v1/jobs/{job_id}/annotated/video")
def get_annotated_video(job_id: str) -> FileResponse:
    path = ANNOTATED_ROOT / f"{job_id}.mp4"
    with _annotated_lock:
        state = _annotated_states.get(job_id)
    if not state or state.get("status") != "ready" or not path.exists():
        raise HTTPException(status_code=409, detail="النسخة المعلّمة غير جاهزة بعد.")
    return FileResponse(
        path=str(path),
        media_type="video/mp4",
        filename=f"analyzed_{job_id}.mp4",
    )


if __name__ == "__main__":
    import uvicorn

    host = os.getenv("VIDEO_SERVICE_HOST", "127.0.0.1")
    port = int(os.getenv("VIDEO_SERVICE_PORT", "8000"))
    uvicorn.run("app.main:app", host=host, port=port, reload=True)
