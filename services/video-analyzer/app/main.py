"""FastAPI Video Processing Microservice (Stage 1 Foundation).

Provides service health diagnostics, CV dependency readiness checks,
strict time-window validation, and Stage 1 job registration endpoints.
Actual frame-by-frame YOLO/ByteTrack/OCR inference is scheduled for Stages 2-3.
"""

from __future__ import annotations

import importlib.util
import os
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, model_validator

ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi"}

app = FastAPI(
    title="AI Football Analyzer DZ - Video Service",
    version="0.1.0",
    description="FastAPI microservice for Stage 1 validation, video probing, and Stage 2+ CV pipeline orchestration.",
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
    supported_formats: list[str]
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
        stage="stage_1_mvp",
        service="ai-football-analyzer-dz-video-service",
        status="ok",
        ffmpeg_available=shutil.which("ffmpeg") is not None,
        opencv_available=_has_module("cv2"),
        yolo_available=_has_module("ultralytics"),
        easyocr_available=_has_module("easyocr"),
        supported_formats=["MP4", "MOV", "AVI"],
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
    file_verified = target.exists() and target.is_file() and target.suffix.lower() in ALLOWED_VIDEO_EXTENSIONS

    job_id = str(uuid.uuid4())
    cv_ready = _has_module("cv2") and _has_module("ultralytics")
    status: Literal["queued_stage1", "ready_for_stage2"] = (
        "ready_for_stage2" if cv_ready and file_verified else "queued_stage1"
    )
    note = (
        "تم التحقق من النطاق الزمني والملف. جاهز لمعالجة الرؤية الحاسوبية في المرحلة الثانية."
        if file_verified
        else "تم التحقق من النطاق الزمني وحفظ الطلب؛ يرجى التأكد من مسار الفيديو المحلي عند تشغيل المرحلة الثانية."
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


@app.get("/api/v1/jobs/{job_id}", response_model=JobRecord)
def get_job(job_id: str) -> JobRecord:
    record = _STAGE1_JOBS.get(job_id)
    if not record:
        raise HTTPException(status_code=404, detail="Analysis job not found")
    return record


if __name__ == "__main__":
    import uvicorn

    host = os.getenv("VIDEO_SERVICE_HOST", "127.0.0.1")
    port = int(os.getenv("VIDEO_SERVICE_PORT", "8000"))
    uvicorn.run("app.main:app", host=host, port=port, reload=True)
