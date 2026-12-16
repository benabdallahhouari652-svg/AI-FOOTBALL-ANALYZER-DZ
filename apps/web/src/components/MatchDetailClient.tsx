"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Clock,
  Play,
  Plus,
  ShieldCheck,
  Square,
  Trash2,
  UserPlus,
} from "lucide-react";
import { AnalysisReportPanel } from "./AnalysisReportPanel";
import { AnalysisTypeBadge, JobStatusBadge } from "./AnalysisBadge";
import { Stage2TrackingPanel } from "./Stage2TrackingPanel";
import { Stage3OcrPanel } from "./Stage3OcrPanel";
import { VisualAnalysisStudio, type StudioCaptureHandle } from "./VisualAnalysisStudio";
import {
  estimateKitSeparationScore,
  formatBytes,
  formatTimeMMSS,
  parseTimeToSeconds,
} from "@/lib/time";
import type {
  AnalysisJobRecord,
  AnalysisType,
  MatchWithJobs,
  PlayerRecord,
  TargetScope,
  TeamSide,
  TrackingResultRecord,
} from "@/lib/types";

interface MatchDetailClientProps {
  initialMatch: MatchWithJobs;
  initialPlayers: PlayerRecord[];
  initialTrackingResults: Record<string, TrackingResultRecord>;
}

export function MatchDetailClient({
  initialMatch,
  initialPlayers,
  initialTrackingResults,
}: MatchDetailClientProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [match, setMatch] = useState<MatchWithJobs>(initialMatch);
  const [players, setPlayers] = useState<PlayerRecord[]>(initialPlayers);
  const [trackingResults, setTrackingResults] = useState<Record<string, TrackingResultRecord>>(
    initialTrackingResults
  );
  const [activePreviewJob, setActivePreviewJob] = useState<AnalysisJobRecord | null>(null);
  const [videoPlaybackWarning, setVideoPlaybackWarning] = useState<string | null>(null);

  // Add new time-windowed analysis job state
  const [jobTeam, setJobTeam] = useState<TeamSide>(initialMatch.selectedTeam);
  const [jobType, setJobType] = useState<AnalysisType>("defensive");
  const [jobScope, setJobScope] = useState<TargetScope>("all_players");
  const [jobPlayerLabel, setJobPlayerLabel] = useState("");
  const [startText, setStartText] = useState("01:00");
  const [endText, setEndText] = useState(
    formatTimeMMSS(Math.min(initialMatch.videoDurationSec || 840, 840))
  );
  const [jobError, setJobError] = useState<string | null>(null);
  const [creatingJob, setCreatingJob] = useState(false);

  // Coach Player Roster CRUD state (foundation for Stage 3 OCR & Tracker ID binding)
  const [playerSide, setPlayerSide] = useState<TeamSide>(initialMatch.selectedTeam);
  const [playerName, setPlayerName] = useState("");
  const [jerseyNumber, setJerseyNumber] = useState("");
  const [position, setPosition] = useState("وسط ميدان");
  const [savingPlayer, setSavingPlayer] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const separation = estimateKitSeparationScore(match.teamOneColor, match.teamTwoColor);

  // Stage 6: visual studio capture handle (annotated stills for reports)
  const visualCaptureRef = useRef<StudioCaptureHandle | null>(null);

  // Prefer the previewed job's tracking, else the latest completed result.
  const visualTracking: TrackingResultRecord | null = (() => {
    if (activePreviewJob && trackingResults[activePreviewJob.id]) {
      return trackingResults[activePreviewJob.id];
    }
    const completed = match.jobs.filter((j) => j.status === "completed" && trackingResults[j.id]);
    return completed.length ? trackingResults[completed[completed.length - 1].id] : null;
  })();

  function previewWindow(job: AnalysisJobRecord) {
    const vid = videoRef.current;
    if (!vid) return;
    setActivePreviewJob(job);
    vid.currentTime = job.startTimeSec;
    void vid.play();
  }

  function stopPreview() {
    videoRef.current?.pause();
    setActivePreviewJob(null);
  }

  function jumpToTimestamp(sec: number) {
    const vid = videoRef.current;
    if (!vid) return;
    setActivePreviewJob(null);
    vid.currentTime = sec;
    vid.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function handleTimeUpdate() {
    const vid = videoRef.current;
    if (!vid || !activePreviewJob) return;
    if (vid.currentTime >= activePreviewJob.endTimeSec) {
      vid.pause();
      setActivePreviewJob(null);
    }
  }

  async function handleAddJob(e: React.FormEvent) {
    e.preventDefault();
    setJobError(null);
    const startSec = parseTimeToSeconds(startText);
    const endSec = parseTimeToSeconds(endText);
    if (startSec === null || endSec === null) {
      setJobError("صيغة التوقيت غير صحيحة. استخدم MM:SS مثل 01:00.");
      return;
    }

    setCreatingJob(true);
    try {
      const res = await fetch(`/api/matches/${match.id}/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedTeam: jobTeam,
          startTimeSec: startSec,
          endTimeSec: endSec,
          analysisType: jobType,
          targetScope: jobScope,
          targetPlayerLabel: jobScope === "single_player" ? jobPlayerLabel : "",
        }),
      });
      const data = (await res.json()) as { job?: AnalysisJobRecord; error?: string };
      if (!res.ok || !data.job) {
        setJobError(data.error || "تعذر إضافة مهمة التحليل.");
        return;
      }
      setMatch((prev) => ({
        ...prev,
        jobs: [data.job!, ...prev.jobs],
      }));
    } finally {
      setCreatingJob(false);
    }
  }

  async function handleAddPlayer(e: React.FormEvent) {
    e.preventDefault();
    setPlayerError(null);
    setSavingPlayer(true);
    try {
      const res = await fetch("/api/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: match.id,
          teamSide: playerSide,
          playerName,
          jerseyNumber: jerseyNumber.trim() === "" ? null : Number(jerseyNumber),
          position,
        }),
      });
      const data = (await res.json()) as { player?: PlayerRecord; error?: string };
      if (!res.ok || !data.player) {
        setPlayerError(data.error || "تعذر حفظ اللاعب.");
        return;
      }
      setPlayers((prev) => [...prev, data.player!]);
      setPlayerName("");
      setJerseyNumber("");
    } finally {
      setSavingPlayer(false);
    }
  }

  async function handleDeletePlayer(playerId: string) {
    const res = await fetch(`/api/players/${playerId}`, { method: "DELETE" });
    if (res.ok) {
      setPlayers((prev) => prev.filter((p) => p.id !== playerId));
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/matches"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 hover:underline"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>العودة إلى مبارياتي</span>
          </Link>
          <h2 className="text-xl font-extrabold text-white">{match.title}</h2>
          <p className="text-xs text-slate-400">
            {match.competition || "بدون مسابقة محددة"} · {match.videoFilename} (
            {match.videoFormat} · {formatBytes(match.videoSizeBytes)} · المدة:{" "}
            {formatTimeMMSS(match.videoDurationSec)})
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-obsidian-900 px-4 py-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-white">
            <span
              className="h-3 w-3 rounded-full border border-white/40"
              style={{ backgroundColor: match.teamOneColor }}
            />
            {match.teamOneName}
          </span>
          <span className="text-slate-500">ضد</span>
          <span className="inline-flex items-center gap-1.5 font-bold text-white">
            <span
              className="h-3 w-3 rounded-full border border-white/40"
              style={{ backgroundColor: match.teamTwoColor }}
            />
            {match.teamTwoName}
          </span>
          <span className="text-slate-600">|</span>
          <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
            <ShieldCheck className="h-3.5 w-3.5" />
            فصل الألوان: {separation.score}%
          </span>
        </div>
      </div>

      {/* Streaming Video Player */}
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-sm font-extrabold text-white">
            مشغل الفيديو المحفوظ (HTTP Range Streaming)
          </h3>
          {activePreviewJob && (
            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-1 font-mono text-emerald-300">
                معاينة مقيدة: {formatTimeMMSS(activePreviewJob.startTimeSec)} →{" "}
                {formatTimeMMSS(activePreviewJob.endTimeSec)}
              </span>
              <button
                type="button"
                onClick={stopPreview}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-amber-300 font-bold"
              >
                <Square className="h-3 w-3" />
                <span>إيقاف</span>
              </button>
            </div>
          )}
        </div>

        {videoPlaybackWarning ? (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-5 text-xs text-amber-200">
            {videoPlaybackWarning}
          </div>
        ) : (
          <video
            ref={videoRef}
            src={`/api/videos/${match.id}/stream`}
            controls
            preload="metadata"
            onTimeUpdate={handleTimeUpdate}
            onError={() =>
              setVideoPlaybackWarning(
                `ملف الفيديو (${match.videoFormat}) محفوظ بأمان على الخادم، لكن المتصفح لا يدعم ترميز العرض المباشر لهذا الملف. سيُعالج تلقائياً عبر OpenCV في المرحلة 2.`
              )
            }
            className="w-full max-h-[450px] rounded-xl bg-black border border-slate-800"
          />
        )}
      </section>

      {/* Stage 6: visual analysis studio (annotation engine + tactical views) */}
      <VisualAnalysisStudio
        match={match}
        tracking={visualTracking}
        players={players}
        captureRef={visualCaptureRef}
      />

      <Stage2TrackingPanel
        match={match}
        jobs={match.jobs}
        initialResults={trackingResults}
        onJobsChange={(nextJobs) =>
          setMatch((prev) => ({
            ...prev,
            jobs: nextJobs,
          }))
        }
        onJumpToTimestamp={jumpToTimestamp}
        onResultsChange={setTrackingResults}
      />

      {/* Stage 3: jersey OCR readings + manual correction / tracker binding */}
      <Stage3OcrPanel
        match={match}
        jobs={match.jobs}
        initialResults={trackingResults}
        players={players}
        onPlayersChange={setPlayers}
        onJumpToTimestamp={jumpToTimestamp}
      />

      {/* Stage 4: evidence-based analysis engine reports */}
      <AnalysisReportPanel
        match={match}
        jobs={match.jobs}
        initialResults={trackingResults}
        players={players}
        onJumpToTimestamp={jumpToTimestamp}
        visualCaptureRef={visualCaptureRef}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Time-Windowed Analysis Jobs */}
        <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="h-5 w-5 text-emerald-400" />
            <h3 className="text-base font-extrabold text-white">
              نطاقات التحليل الزمنية لهذه المباراة ({match.jobs.length})
            </h3>
          </div>

          <div className="space-y-3">
            {match.jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1 rounded-lg">
                      {formatTimeMMSS(job.startTimeSec)} → {formatTimeMMSS(job.endTimeSec)}
                    </span>
                    <AnalysisTypeBadge type={job.analysisType} />
                    <JobStatusBadge status={job.status} />
                  </div>
                  {!videoPlaybackWarning && (
                    <button
                      type="button"
                      onClick={() => previewWindow(job)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 px-2.5 py-1 text-xs font-bold"
                    >
                      <Play className="h-3 w-3" />
                      <span>معاينة المقطع</span>
                    </button>
                  )}
                </div>

                <div className="text-xs text-slate-300 flex flex-wrap gap-3">
                  <span>
                    الفريق:{" "}
                    <strong className="text-white">
                      {job.selectedTeam === "team_one" ? match.teamOneName : match.teamTwoName}
                    </strong>
                  </span>
                  <span>
                    النطاق:{" "}
                    {job.targetScope === "all_players"
                      ? "جميع اللاعبين"
                      : `لاعب محدد (${job.targetPlayerLabel || "غير مسمى"})`}
                  </span>
                </div>
                {job.stageNote && <p className="text-[11px] text-slate-400">{job.stageNote}</p>}
              </div>
            ))}
          </div>

          {/* Add Another Time Window */}
          <form
            onSubmit={handleAddJob}
            className="rounded-xl border border-slate-800 bg-obsidian-950/60 p-4 space-y-3 pt-4"
          >
            <p className="text-xs font-extrabold text-emerald-300 flex items-center gap-1.5">
              <Plus className="h-4 w-4" />
              <span>إضافة فترة تحليل جديدة على نفس المباراة</span>
            </p>
            {jobError && <p className="text-xs text-rose-400">{jobError}</p>}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">البداية (MM:SS)</label>
                <input
                  type="text"
                  value={startText}
                  onChange={(e) => setStartText(e.target.value)}
                  dir="ltr"
                  className="w-full rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">النهاية (MM:SS)</label>
                <input
                  type="text"
                  value={endText}
                  onChange={(e) => setEndText(e.target.value)}
                  dir="ltr"
                  className="w-full rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-1.5 font-mono text-xs text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <select
                value={jobTeam}
                onChange={(e) => setJobTeam(e.target.value as TeamSide)}
                className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              >
                <option value="team_one">{match.teamOneName}</option>
                <option value="team_two">{match.teamTwoName}</option>
              </select>

              <select
                value={jobType}
                onChange={(e) => setJobType(e.target.value as AnalysisType)}
                className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              >
                <option value="comprehensive">تحليل شامل</option>
                <option value="defensive">التحليل الدفاعي</option>
                <option value="offensive">التحليل الهجومي</option>
                <option value="tactical">التحليل التكتيكي</option>
                <option value="goalkeeper">تحليل حراس المرمى</option>
                <option value="individual">تحليل لاعب محدد</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <select
                value={jobScope}
                onChange={(e) => setJobScope(e.target.value as TargetScope)}
                className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              >
                <option value="all_players">جميع اللاعبين</option>
                <option value="single_player">لاعب محدد</option>
              </select>
              {jobScope === "single_player" && (
                <input
                  type="text"
                  value={jobPlayerLabel}
                  onChange={(e) => setJobPlayerLabel(e.target.value)}
                  placeholder="رقم أو اسم اللاعب"
                  className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={creatingJob}
              className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-2 text-xs"
            >
              {creatingJob ? "جارٍ الحفظ..." : "إضافة نطاق التحليل"}
            </button>
          </form>
        </section>

        {/* Coach Player Roster (Manual Registration & Stage 3 Prep) */}
        <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-extrabold text-white">
                سجل لاعبي المباراة ({players.length})
              </h3>
              <p className="text-[11px] text-slate-400">
                يُستخدم لتثبيت أسماء وأرقام اللاعبين يدوياً وربط معرفات التتبع وOCR في المرحلة 3.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAddPlayer}
            className="rounded-xl border border-slate-800 bg-obsidian-950/60 p-4 space-y-3"
          >
            {playerError && <p className="text-xs text-rose-400">{playerError}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                value={playerSide}
                onChange={(e) => setPlayerSide(e.target.value as TeamSide)}
                className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              >
                <option value="team_one">{match.teamOneName}</option>
                <option value="team_two">{match.teamTwoName}</option>
              </select>
              <input
                type="text"
                required
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="اسم اللاعب (مثال: رياض)"
                className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={0}
                max={99}
                value={jerseyNumber}
                onChange={(e) => setJerseyNumber(e.target.value)}
                placeholder="رقم القميص (0-99)"
                className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              />
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
              >
                <option value="حارس مرمى">حارس مرمى</option>
                <option value="مدافع">مدافع</option>
                <option value="ظهير">ظهير</option>
                <option value="وسط ميدان">وسط ميدان</option>
                <option value="جناح">جناح</option>
                <option value="مهاجم">مهاجم</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={savingPlayer}
              className="w-full rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 font-bold py-2 text-xs"
            >
              {savingPlayer ? "جارٍ الإضافة..." : "إضافة لاعب إلى القائمة"}
            </button>
          </form>

          {players.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">
              لم يضف المدرب لاعبين لهذه المباراة بعد — لا يتم اختراع أي أسماء أو أرقام تلقائياً.
            </p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {players.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-obsidian-950/70 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 font-mono font-bold text-emerald-300">
                      {p.jerseyNumber !== null ? p.jerseyNumber : "?"}
                    </span>
                    <div>
                      <p className="font-bold text-white">{p.playerName}</p>
                      <p className="text-[11px] text-slate-400">
                        {p.teamSide === "team_one" ? match.teamOneName : match.teamTwoName} ·{" "}
                        {p.position}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeletePlayer(p.id)}
                    className="text-slate-500 hover:text-rose-400 p-1"
                    title="حذف اللاعب"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
