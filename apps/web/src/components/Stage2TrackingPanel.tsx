"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Camera,
  Cpu,
  Loader2,
  Play,
  ShieldAlert,
  Square,
  Target,
} from "lucide-react";
import { AnalysisTypeBadge, JobStatusBadge } from "./AnalysisBadge";
import { formatTimeMMSS } from "@/lib/time";
import type {
  AnalysisJobRecord,
  MatchWithJobs,
  TrackerEngine,
  TrackingResultRecord,
} from "@/lib/types";

interface Stage2TrackingPanelProps {
  match: MatchWithJobs;
  jobs: AnalysisJobRecord[];
  initialResults: Record<string, TrackingResultRecord>;
  onJobsChange: (nextJobs: AnalysisJobRecord[]) => void;
  onJumpToTimestamp: (sec: number) => void;
  onResultsChange?: (results: Record<string, TrackingResultRecord>) => void;
}

export function Stage2TrackingPanel({
  match,
  jobs,
  initialResults,
  onJobsChange,
  onJumpToTimestamp,
  onResultsChange,
}: Stage2TrackingPanelProps) {
  const [selectedJobId, setSelectedJobId] = useState<string>(jobs[0]?.id || "");
  const [resultsByJob, setResultsByJob] =
    useState<Record<string, TrackingResultRecord>>(initialResults);
  const [trackerEngine, setTrackerEngine] = useState<TrackerEngine>("bytetrack");
  const [sampleFps, setSampleFps] = useState<number>(2);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || jobs[0] || null;
  const activeResult = selectedJob ? resultsByJob[selectedJob.id] || null : null;

  useEffect(() => {
    if (!selectedJobId && jobs[0]) {
      setSelectedJobId(jobs[0].id);
    }
  }, [jobs, selectedJobId]);

  const isRunning =
    selectedJob?.status === "queued_worker" || selectedJob?.status === "processing";

  // Share freshly completed results with sibling panels (Stage 3 OCR / Stage 4)
  useEffect(() => {
    onResultsChange?.(resultsByJob);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultsByJob]);

  useEffect(() => {
    if (!selectedJob || !isRunning) return;
    let active = true;

    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${selectedJob.id}`, { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          job: AnalysisJobRecord;
          trackingResult: TrackingResultRecord | null;
        };
        onJobsChange(jobs.map((j) => (j.id === data.job.id ? data.job : j)));
        if (data.trackingResult) {
          setResultsByJob((prev) => ({
            ...prev,
            [data.job.id]: data.trackingResult!,
          }));
        }
      } catch {
        // Ignore transient network errors while polling
      }
    }, 1500);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [selectedJob, isRunning, jobs, onJobsChange]);

  async function handleStartTracking() {
    if (!selectedJob) return;
    setError(null);
    setStarting(true);
    try {
      const res = await fetch(`/api/jobs/${selectedJob.id}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ trackerEngine, sampleFps }),
      });
      const data = (await res.json()) as { job?: AnalysisJobRecord; error?: string };
      if (!res.ok || !data.job) {
        setError(data.error || "تعذر تشغيل معالجة الفيديو.");
        return;
      }
      onJobsChange(jobs.map((j) => (j.id === data.job!.id ? data.job! : j)));
    } catch {
      setError("تعذر الاتصال بخادم التطبيق.");
    } finally {
      setStarting(false);
    }
  }

  async function handleCancel() {
    if (!selectedJob) return;
    const res = await fetch(`/api/jobs/${selectedJob.id}/cancel`, { method: "POST" });
    const data = (await res.json()) as { job?: AnalysisJobRecord };
    if (res.ok && data.job) {
      onJobsChange(jobs.map((j) => (j.id === data.job!.id ? data.job! : j)));
    }
  }

  if (!selectedJob) {
    return null;
  }

  return (
    <section className="rounded-2xl border border-emerald-500/25 bg-obsidian-900/95 p-5 sm:p-6 space-y-6">
      {/* Header + Job Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-white">
              محرك الرؤية الحاسوبية: اكتشاف اللاعبين والكرة وتتبعهم (المرحلة 2)
            </h3>
            <p className="text-xs text-slate-400">
              يعالج الإطارات حصرياً ضمن النطاق المختار ({formatTimeMMSS(selectedJob.startTimeSec)} →{" "}
              {formatTimeMMSS(selectedJob.endTimeSec)}) عبر OpenCV وYOLOv8 و{trackerEngine.toUpperCase()}.
            </p>
          </div>
        </div>

        {jobs.length > 1 && (
          <select
            value={selectedJob.id}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
          >
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {formatTimeMMSS(j.startTimeSec)} → {formatTimeMMSS(j.endTimeSec)} ({j.analysisType})
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Control Bar */}
      <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-lg">
              {formatTimeMMSS(selectedJob.startTimeSec)} → {formatTimeMMSS(selectedJob.endTimeSec)}
            </span>
            <AnalysisTypeBadge type={selectedJob.analysisType} />
            <JobStatusBadge status={selectedJob.status} />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={trackerEngine}
              disabled={isRunning}
              onChange={(e) => setTrackerEngine(e.target.value as TrackerEngine)}
              className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-1.5 text-xs text-white disabled:opacity-50"
            >
              <option value="bytetrack">ByteTrack (متوازن)</option>
              <option value="botsort">BoT-SORT (دقيق لحركة الكاميرا)</option>
            </select>

            <select
              value={sampleFps}
              disabled={isRunning}
              onChange={(e) => setSampleFps(Number(e.target.value))}
              className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-1.5 text-xs text-white disabled:opacity-50"
            >
              <option value={1}>1 إطار/ث (أسرع للمقاطع الطويلة)</option>
              <option value={2}>2 إطار/ث (موصى به)</option>
              <option value={4}>4 إطار/ث (دقيق للمقاطع القصيرة)</option>
            </select>

            {isRunning ? (
              <button
                type="button"
                onClick={handleCancel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 font-bold px-4 py-2 text-xs"
              >
                <Square className="h-3.5 w-3.5" />
                <span>إلغاء المعالجة</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartTracking}
                disabled={starting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold px-4 py-2 text-xs transition-colors"
              >
                {starting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                <span>
                  {activeResult ? "إعادة تشغيل التتبع" : "تشغيل الكشف والتتبع الآن"}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Progress Bar */}
        {(isRunning || selectedJob.status === "failed" || selectedJob.progress > 0) && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">{selectedJob.stageNote}</span>
              <span className="font-mono font-bold text-emerald-400">
                {selectedJob.progress}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-all duration-300 ${
                  selectedJob.status === "failed"
                    ? "bg-rose-500"
                    : "bg-gradient-to-l from-emerald-400 to-emerald-600"
                }`}
                style={{ width: `${selectedJob.progress}%` }}
              />
            </div>
            {selectedJob.errorMessage && (
              <p className="text-xs text-rose-400">{selectedJob.errorMessage}</p>
            )}
          </div>
        )}
      </div>

      {/* Real Stage 2 Results */}
      {activeResult && (
        <div className="space-y-6">
          {/* Summary Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5">
              <p className="text-[11px] text-slate-400">إطارات معالَجة</p>
              <p className="text-xl font-extrabold text-white mt-1 tabular-nums">
                {activeResult.framesProcessed}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5">
              <p className="text-[11px] text-slate-400">إجمالي مسارات اللاعبين</p>
              <p className="text-xl font-extrabold text-white mt-1 tabular-nums">
                {activeResult.totalPlayerTracks}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5">
              <p className="text-[11px] text-slate-400 truncate">{match.teamOneName}</p>
              <p className="text-xl font-extrabold text-emerald-400 mt-1 tabular-nums">
                {activeResult.teamOneTracks}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5">
              <p className="text-[11px] text-slate-400 truncate">{match.teamTwoName}</p>
              <p className="text-xl font-extrabold text-sky-300 mt-1 tabular-nums">
                {activeResult.teamTwoTracks}
              </p>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5">
              <p className="text-[11px] text-amber-300">حالات غير مؤكدة</p>
              <p className="text-xl font-extrabold text-amber-200 mt-1 tabular-nums">
                {activeResult.uncertainTracks}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5">
              <p className="text-[11px] text-slate-400">نسبة رصد الكرة</p>
              <p className="text-xl font-extrabold text-yellow-300 mt-1 tabular-nums">
                {Math.round(activeResult.ballDetectionRate * 100)}%
              </p>
            </div>
          </div>

          {/* Calibration Credibility Notice */}
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-xs text-amber-200 flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{activeResult.calibrationNote}</span>
          </div>

          {/* Annotated Keyframes Gallery */}
          {activeResult.keyframes.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-emerald-400" />
                <h4 className="text-sm font-extrabold text-white">
                  لقطات التحقق البصرية بالتوقيت الأصلي ({activeResult.keyframes.length})
                </h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeResult.keyframes.map((kf) => (
                  <div
                    key={kf.filename}
                    className="overflow-hidden rounded-xl border border-slate-800 bg-obsidian-950/90"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/api/jobs/${selectedJob.id}/frames/${kf.filename}`}
                      alt={`Frame at ${kf.timestampLabel}`}
                      className="w-full h-44 object-cover bg-black"
                      loading="lazy"
                    />
                    <div className="p-3 flex items-center justify-between gap-2 text-xs">
                      <div className="space-y-0.5">
                        <p className="font-mono font-bold text-emerald-300">
                          {kf.timestampLabel}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          لاعبون: {kf.playersCount} · الكرة:{" "}
                          {kf.ballDetected ? "مرصودة" : "غير ظاهرة"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToTimestamp(kf.timestampSec)}
                        className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 px-2.5 py-1 text-[11px] font-bold"
                      >
                        عرض في الفيديو
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Normalized Camera Coordinates Activity Map + Track Table */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <div className="lg:col-span-2 rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-emerald-400" />
                <h4 className="text-sm font-extrabold text-white">
                  توزيع المواضع داخل إطار الكاميرا [0–1]
                </h4>
              </div>
              <svg
                viewBox="0 0 160 90"
                className="w-full rounded-lg border border-emerald-500/25 bg-pitch-950"
              >
                <rect
                  x="2"
                  y="2"
                  width="156"
                  height="86"
                  fill="none"
                  stroke="rgba(16,185,129,0.25)"
                  strokeWidth="0.6"
                />
                <line
                  x1="80"
                  y1="2"
                  x2="80"
                  y2="88"
                  stroke="rgba(16,185,129,0.2)"
                  strokeWidth="0.5"
                />
                {activeResult.tracks.map((trk) => {
                  const pt = trk.samplePoints[Math.floor(trk.samplePoints.length / 2)];
                  if (!pt) return null;
                  const fill =
                    trk.teamSide === "team_one"
                      ? match.teamOneColor
                      : trk.teamSide === "team_two"
                      ? match.teamTwoColor
                      : "#f59e0b";
                  return (
                    <circle
                      key={`dot-${trk.trackId}`}
                      cx={pt.x * 160}
                      cy={pt.y * 90}
                      r="2.2"
                      fill={fill}
                      stroke="#ffffff"
                      strokeWidth="0.4"
                    />
                  );
                })}
                {activeResult.ballPoints.slice(0, 60).map((bp, i) => (
                  <circle
                    key={`ball-${i}`}
                    cx={bp.x * 160}
                    cy={bp.y * 90}
                    r="1.3"
                    fill="#facc15"
                    opacity="0.85"
                  />
                ))}
              </svg>
              <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: match.teamOneColor }}
                  />
                  {match.teamOneName}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: match.teamTwoColor }}
                  />
                  {match.teamTwoName}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                  غير مؤكد
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-yellow-400" />
                  الكرة
                </span>
              </div>
            </div>

            <div className="lg:col-span-3 rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-emerald-400" />
                  <h4 className="text-sm font-extrabold text-white">
                    مسارات التتبع المكتشفة ({activeResult.tracks.length})
                  </h4>
                </div>
                <span className="text-[11px] text-slate-400">
                  بدون تخمين أرقام القمصان (تُقرأ في المرحلة 3)
                </span>
              </div>

              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-xs text-start">
                  <thead className="text-[11px] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 px-2 text-start">معرّف التتبع</th>
                      <th className="py-2 px-2 text-start">تصنيف الفريق</th>
                      <th className="py-2 px-2 text-start">الثقة</th>
                      <th className="py-2 px-2 text-start">لون القميص</th>
                      <th className="py-2 px-2 text-start">نطاق الظهور</th>
                      <th className="py-2 px-2 text-start">الإطارات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {activeResult.tracks.map((trk) => {
                      const teamLabel =
                        trk.teamSide === "team_one"
                          ? match.teamOneName
                          : trk.teamSide === "team_two"
                          ? match.teamTwoName
                          : "غير مؤكد";
                      return (
                        <tr key={trk.trackId} className="hover:bg-obsidian-900/60">
                          <td className="py-2 px-2 font-mono font-bold text-white">
                            #{trk.trackId}
                          </td>
                          <td className="py-2 px-2">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                trk.teamSide === "team_one"
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : trk.teamSide === "team_two"
                                  ? "bg-sky-500/15 text-sky-300"
                                  : "bg-amber-500/15 text-amber-300"
                              }`}
                            >
                              {teamLabel}
                            </span>
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-200">
                            {Math.round(trk.teamConfidence * 100)}%
                          </td>
                          <td className="py-2 px-2">
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
                              <span
                                className="h-3 w-3 rounded border border-white/30"
                                style={{ backgroundColor: trk.avgJerseyHex }}
                              />
                              {trk.avgJerseyHex}
                            </span>
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-300">
                            <button
                              type="button"
                              onClick={() => onJumpToTimestamp(trk.firstSeenSec)}
                              className="hover:text-emerald-400 underline decoration-dotted"
                            >
                              {formatTimeMMSS(trk.firstSeenSec)} → {formatTimeMMSS(trk.lastSeenSec)}
                            </button>
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-300">
                            {trk.framesSeen}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
