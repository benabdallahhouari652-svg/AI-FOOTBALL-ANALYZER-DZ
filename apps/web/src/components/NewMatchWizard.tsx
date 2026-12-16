"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  Play,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Square,
  UploadCloud,
  Users,
} from "lucide-react";
import {
  estimateKitSeparationScore,
  formatBytes,
  formatTimeMMSS,
  parseTimeToSeconds,
  validateTimeWindow,
} from "@/lib/time";
import type { AnalysisType, TargetScope, TeamSide } from "@/lib/types";

const KIT_SWATCHES = [
  { label: "أخضر", hex: "#10b981" },
  { label: "أبيض", hex: "#f8fafc" },
  { label: "أحمر", hex: "#ef4444" },
  { label: "أزرق ملكي", hex: "#2563eb" },
  { label: "سماوي", hex: "#0ea5e9" },
  { label: "أصفر", hex: "#eab308" },
  { label: "أسود", hex: "#111827" },
  { label: "برتقالي", hex: "#f97316" },
];

const ANALYSIS_OPTIONS: Array<{
  id: AnalysisType;
  title: string;
  desc: string;
}> = [
  {
    id: "comprehensive",
    title: "تحليل شامل للفريق",
    desc: "دفاعي + هجومي + تكتيكي ضمن الفترة المحددة.",
  },
  {
    id: "defensive",
    title: "التحليل الدفاعي",
    desc: "التنظيم الدفاعي، التمركز، التغطية، الضغط، المساحات.",
  },
  {
    id: "offensive",
    title: "التحليل الهجومي",
    desc: "بناء اللعب، التحركات، التمريرات المرئية، والإنهاء.",
  },
  {
    id: "tactical",
    title: "التحليل التكتيكي",
    desc: "التحولات، الضغط العالي، استرجاع الكرة، واستغلال المساحات.",
  },
  {
    id: "goalkeeper",
    title: "تحليل حراس المرمى",
    desc: "التمركز، التصديات، الكرات العالية، الخروج، واللعب بالقدم.",
  },
  {
    id: "individual",
    title: "تحليل لاعب محدد",
    desc: "متابعة الأداء الفردي والقرارات للاعب معين.",
  },
];

const CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB slices without full RAM buffering

export function NewMatchWizard() {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Video file & upload state
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [browserCodecWarning, setBrowserCodecWarning] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [manualDurationInput, setManualDurationInput] = useState<string>("90:00");
  const [currentPlaySec, setCurrentPlaySec] = useState<number>(0);
  const [isPreviewingSegment, setIsPreviewingSegment] = useState<boolean>(false);

  const [uploadStatus, setUploadStatus] = useState<
    "idle" | "uploading" | "completed" | "error"
  >("idle");
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadedChunksCount, setUploadedChunksCount] = useState<number>(0);
  const [totalChunksCount, setTotalChunksCount] = useState<number>(0);
  const [uploadId, setUploadId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Match & Time Window state
  const [title, setTitle] = useState("");
  const [competition, setCompetition] = useState("");
  const [matchDate, setMatchDate] = useState("");
  const [notes, setNotes] = useState("");

  const [startTimeSec, setStartTimeSec] = useState<number>(0);
  const [endTimeSec, setEndTimeSec] = useState<number>(0);
  const [startText, setStartText] = useState<string>("00:00");
  const [endText, setEndText] = useState<string>("00:00");

  // Team configuration
  const [teamOneName, setTeamOneName] = useState("الفريق الأول");
  const [teamOneColor, setTeamOneColor] = useState("#10b981");
  const [teamOneSecondaryColor, setTeamOneSecondaryColor] = useState("#ffffff");

  const [teamTwoName, setTeamTwoName] = useState("الفريق الثاني");
  const [teamTwoColor, setTeamTwoColor] = useState("#ef4444");
  const [teamTwoSecondaryColor, setTeamTwoSecondaryColor] = useState("#111827");

  const [selectedTeam, setSelectedTeam] = useState<TeamSide>("team_one");
  const [analysisType, setAnalysisType] = useState<AnalysisType>("comprehensive");
  const [targetScope, setTargetScope] = useState<TargetScope>("all_players");
  const [targetPlayerLabel, setTargetPlayerLabel] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      abortControllerRef.current?.abort();
    };
  }, [previewUrl]);

  const kitSeparation = useMemo(
    () => estimateKitSeparationScore(teamOneColor, teamTwoColor),
    [teamOneColor, teamTwoColor]
  );

  const timeValidation = useMemo(
    () => validateTimeWindow(startTimeSec, endTimeSec, durationSec),
    [startTimeSec, endTimeSec, durationSec]
  );

  function syncWindow(nextStart: number, nextEnd: number) {
    const safeStart = Math.max(0, Math.floor(nextStart));
    const safeEnd = Math.max(safeStart, Math.floor(nextEnd));
    setStartTimeSec(safeStart);
    setEndTimeSec(safeEnd);
    setStartText(formatTimeMMSS(safeStart));
    setEndText(formatTimeMMSS(safeEnd));
  }

  function handleFileSelected(selectedFile: File | null) {
    if (!selectedFile) return;
    const ext = selectedFile.name.split(".").pop()?.toLowerCase() || "";
    if (!["mp4", "mov", "avi"].includes(ext)) {
      setUploadError("صيغة الملف غير مدعومة. يرجى اختيار MP4 أو MOV أو AVI.");
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    abortControllerRef.current?.abort();

    const objectUrl = URL.createObjectURL(selectedFile);
    setFile(selectedFile);
    setPreviewUrl(objectUrl);
    setBrowserCodecWarning(null);
    setUploadStatus("idle");
    setUploadProgress(0);
    setUploadedChunksCount(0);
    setTotalChunksCount(Math.ceil(selectedFile.size / CHUNK_SIZE_BYTES));
    setUploadId(null);
    setUploadError(null);
    setDurationSec(0);
    setCurrentPlaySec(0);
    syncWindow(0, 0);

    if (!title.trim()) {
      const base = selectedFile.name.replace(/\.[^/.]+$/, "");
      setTitle(base);
    }
  }

  function handleVideoMetadataLoaded() {
    const vid = videoRef.current;
    if (!vid || !Number.isFinite(vid.duration) || vid.duration <= 0) return;
    const dur = Math.floor(vid.duration);
    setDurationSec(dur);
    const defaultStart = dur >= 120 ? 60 : 0;
    const defaultEnd = dur >= 840 ? 840 : dur;
    syncWindow(defaultStart, defaultEnd);
  }

  function handleVideoError() {
    setBrowserCodecWarning(
      "تعذّر تشغيل معاينة هذا الترميز داخل المتصفح (شائع في بعض ملفات AVI/MOV). يمكنك مع ذلك رفع الملف بأمان ليُعالج على الخادم بـ OpenCV، وتحديد مدة الفيديو يدوياً أدناه."
    );
    const fallbackDur = parseTimeToSeconds(manualDurationInput) || 5400;
    setDurationSec(fallbackDur);
    syncWindow(60, Math.min(840, fallbackDur));
  }

  function applyManualDuration() {
    const parsed = parseTimeToSeconds(manualDurationInput);
    if (!parsed || parsed <= 0) {
      setFormError("يرجى إدخال مدة فيديو صالحة بصيغة MM:SS أو HH:MM:SS.");
      return;
    }
    setDurationSec(parsed);
    const clampedEnd = endTimeSec > 0 && endTimeSec <= parsed ? endTimeSec : Math.min(parsed, 840);
    syncWindow(Math.min(startTimeSec, Math.max(0, clampedEnd - 1)), clampedEnd);
    setFormError(null);
  }

  function handleTimeUpdate() {
    const vid = videoRef.current;
    if (!vid) return;
    setCurrentPlaySec(vid.currentTime);
    if (isPreviewingSegment && endTimeSec > 0 && vid.currentTime >= endTimeSec) {
      vid.pause();
      setIsPreviewingSegment(false);
    }
  }

  function handlePlaySegmentPreview() {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = startTimeSec;
    setIsPreviewingSegment(true);
    void vid.play();
  }

  function handleStopPreview() {
    const vid = videoRef.current;
    if (!vid) return;
    vid.pause();
    setIsPreviewingSegment(false);
  }

  function handleStartInputBlur() {
    const parsed = parseTimeToSeconds(startText);
    if (parsed === null) {
      setStartText(formatTimeMMSS(startTimeSec));
      return;
    }
    const maxStart = durationSec > 1 ? durationSec - 1 : 0;
    const clamped = Math.min(Math.max(0, parsed), maxStart);
    const nextEnd = clamped >= endTimeSec ? Math.min(durationSec || clamped + 60, clamped + 60) : endTimeSec;
    syncWindow(clamped, nextEnd);
  }

  function handleEndInputBlur() {
    const parsed = parseTimeToSeconds(endText);
    if (parsed === null) {
      setEndText(formatTimeMMSS(endTimeSec));
      return;
    }
    const maxEnd = durationSec > 0 ? durationSec : parsed;
    const clamped = Math.min(Math.max(startTimeSec + 1, parsed), maxEnd);
    syncWindow(startTimeSec, clamped);
  }

  async function runChunkedUpload(targetFile: File): Promise<string> {
    setUploadStatus("uploading");
    setUploadError(null);
    setUploadProgress(0);
    setUploadedChunksCount(0);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const initRes = await fetch("/api/uploads/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        filename: targetFile.name,
        mimeType: targetFile.type || "application/octet-stream",
        totalSizeBytes: targetFile.size,
        chunkSizeBytes: CHUNK_SIZE_BYTES,
      }),
    });

    const initData = (await initRes.json()) as {
      session?: { id: string; chunkSizeBytes: number; totalChunks: number };
      error?: string;
    };

    if (!initRes.ok || !initData.session) {
      throw new Error(initData.error || "فشل تهيئة جلسة الرفع.");
    }

    const sessionId = initData.session.id;
    const chunkSize = initData.session.chunkSizeBytes;
    const totalChunks = initData.session.totalChunks;
    setTotalChunksCount(totalChunks);

    for (let index = 0; index < totalChunks; index += 1) {
      const start = index * chunkSize;
      const end = Math.min(start + chunkSize, targetFile.size);
      const blobSlice = targetFile.slice(start, end);

      const chunkRes = await fetch(`/api/uploads/${sessionId}/chunk?index=${index}`, {
        method: "PUT",
        signal: controller.signal,
        headers: { "Content-Type": "application/octet-stream" },
        body: blobSlice,
      });

      if (!chunkRes.ok) {
        const errBody = (await chunkRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `فشل رفع الجزء ${index + 1}`);
      }

      setUploadedChunksCount(index + 1);
      setUploadProgress(Math.round(((index + 1) / totalChunks) * 100));
    }

    const completeRes = await fetch(`/api/uploads/${sessionId}/complete`, {
      method: "POST",
      signal: controller.signal,
    });
    const completeData = (await completeRes.json()) as { error?: string };
    if (!completeRes.ok) {
      throw new Error(completeData.error || "فشل تجميع الفيديو على الخادم.");
    }

    setUploadId(sessionId);
    setUploadStatus("completed");
    return sessionId;
  }

  async function handleUploadClick() {
    if (!file) return;
    try {
      await runChunkedUpload(file);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        setUploadStatus("idle");
        setUploadError("تم إلغاء الرفع.");
        return;
      }
      setUploadStatus("error");
      setUploadError(error instanceof Error ? error.message : "حدث خطأ أثناء الرفع.");
    }
  }

  async function handleSubmitMatch(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!file) {
      setFormError("يرجى اختيار فيديو المباراة أولاً (MP4, MOV, AVI).");
      return;
    }
    if (!title.trim()) {
      setFormError("يرجى إدخال عنوان المباراة.");
      return;
    }
    if (!timeValidation.valid) {
      setFormError(timeValidation.error || "يرجى تحديد فترة زمنية صحيحة.");
      return;
    }

    setSubmitting(true);
    try {
      let resolvedUploadId = uploadId;
      if (!resolvedUploadId || uploadStatus !== "completed") {
        resolvedUploadId = await runChunkedUpload(file);
      }

      const res = await fetch("/api/matches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          uploadId: resolvedUploadId,
          title,
          competition,
          matchDate,
          notes,
          teamOneName,
          teamOneColor,
          teamOneSecondaryColor,
          teamTwoName,
          teamTwoColor,
          teamTwoSecondaryColor,
          selectedTeam,
          videoDurationSec: durationSec || endTimeSec,
          startTimeSec,
          endTimeSec,
          analysisType,
          targetScope,
          targetPlayerLabel: targetScope === "single_player" ? targetPlayerLabel : "",
        }),
      });

      const data = (await res.json()) as { match?: { id: string }; error?: string };
      if (!res.ok || !data.match) {
        setFormError(data.error || "تعذر حفظ بيانات المباراة.");
        return;
      }

      router.push(`/matches/${data.match.id}`);
      router.refresh();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "فشل حفظ المباراة.");
    } finally {
      setSubmitting(false);
    }
  }

  const startPercent = durationSec > 0 ? (startTimeSec / durationSec) * 100 : 0;
  const endPercent = durationSec > 0 ? (endTimeSec / durationSec) * 100 : 0;

  return (
    <form onSubmit={handleSubmitMatch} className="space-y-6">
      {formError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{formError}</span>
        </div>
      )}

      {/* 1. Video Upload & Preview */}
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">
                1. رفع فيديو المباراة (Chunked Upload)
              </h2>
              <p className="text-xs text-slate-400">
                يدعم MP4 وMOV وAVI عبر التقطيع الآمن (5 MB لكل جزء) دون تحميل كامل الملف في الذاكرة.
              </p>
            </div>
          </div>

          {file && (
            <span className="inline-flex items-center gap-2 rounded-lg bg-obsidian-950 border border-slate-700 px-3 py-1.5 text-xs text-slate-200">
              <span className="font-mono text-emerald-400">
                {file.name.split(".").pop()?.toUpperCase()}
              </span>
              <span>·</span>
              <span>{formatBytes(file.size)}</span>
              {durationSec > 0 && (
                <>
                  <span>·</span>
                  <span className="font-mono">{formatTimeMMSS(durationSec)}</span>
                </>
              )}
            </span>
          )}
        </div>

        {!file ? (
          <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-emerald-500/35 bg-obsidian-950/70 hover:border-emerald-400 hover:bg-obsidian-950 p-10 cursor-pointer transition-all text-center space-y-3">
            <UploadCloud className="h-12 w-12 text-emerald-400" />
            <div className="space-y-1">
              <p className="text-sm font-extrabold text-white">
                اضغط لاختيار فيديو المباراة أو اسحب الملف هنا
              </p>
              <p className="text-xs text-slate-400">
                الصيغ المدعومة: MP4، MOV، AVI — يمكن تحليل المباريات الكاملة حتى 2 GB+
              </p>
            </div>
            <input
              type="file"
              accept=".mp4,.mov,.avi,video/mp4,video/quicktime,video/x-msvideo"
              className="hidden"
              onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
            />
          </label>
        ) : (
          <div className="space-y-4">
            {/* Video Preview */}
            <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-black">
              {previewUrl && !browserCodecWarning ? (
                <video
                  ref={videoRef}
                  src={previewUrl}
                  controls
                  onLoadedMetadata={handleVideoMetadataLoaded}
                  onTimeUpdate={handleTimeUpdate}
                  onError={handleVideoError}
                  className="w-full max-h-[420px] bg-black"
                />
              ) : (
                <div className="p-6 text-center space-y-3 bg-obsidian-950">
                  <AlertTriangle className="h-8 w-8 text-amber-400 mx-auto" />
                  <p className="text-sm text-amber-200 max-w-xl mx-auto">
                    {browserCodecWarning}
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <input
                      type="text"
                      value={manualDurationInput}
                      onChange={(e) => setManualDurationInput(e.target.value)}
                      placeholder="90:00"
                      className="w-28 rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-1.5 text-sm font-mono text-center text-white"
                    />
                    <button
                      type="button"
                      onClick={applyManualDuration}
                      className="rounded-lg bg-emerald-500 text-slate-950 font-bold px-3 py-1.5 text-xs"
                    >
                      تأكيد المدة يدوياً
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Chunked Upload Controls & Progress */}
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-white truncate max-w-md">{file.name}</p>
                  <p className="text-slate-400">
                    {uploadStatus === "completed"
                      ? `اكتمل الرفع وتجميع الملف (${totalChunksCount} أجزاء)`
                      : uploadStatus === "uploading"
                      ? `جارٍ رفع الأجزاء: ${uploadedChunksCount} / ${totalChunksCount} (${uploadProgress}%)`
                      : `جاهز للرفع على ${totalChunksCount} جزء (${formatBytes(CHUNK_SIZE_BYTES)}/جزء)`}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {uploadStatus === "idle" || uploadStatus === "error" ? (
                    <button
                      type="button"
                      onClick={handleUploadClick}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-3.5 py-2 text-xs"
                    >
                      <UploadCloud className="h-4 w-4" />
                      <span>بدء الرفع المجزأ الآن</span>
                    </button>
                  ) : uploadStatus === "uploading" ? (
                    <button
                      type="button"
                      onClick={() => abortControllerRef.current?.abort()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-300 font-bold px-3.5 py-2 text-xs"
                    >
                      <Square className="h-3.5 w-3.5" />
                      <span>إيقاف الرفع</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 font-bold px-3 py-1.5 text-xs">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>مرفوع ومحفوظ بأمان</span>
                    </span>
                  )}

                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 hover:border-slate-500 bg-obsidian-900 text-slate-200 font-semibold px-3 py-2 text-xs cursor-pointer">
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>تغيير الفيديو</span>
                    <input
                      type="file"
                      accept=".mp4,.mov,.avi,video/mp4,video/quicktime,video/x-msvideo"
                      className="hidden"
                      onChange={(e) => handleFileSelected(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-gradient-to-l from-emerald-400 to-emerald-600 transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>

              {uploadError && <p className="text-xs text-rose-400">{uploadError}</p>}
            </div>
          </div>
        )}
      </section>

      {/* 2. Time Window Selection */}
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Scissors className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">
                2. تحديد الفترة الزمنية للتحليل (التوقيت الأصلي للمباراة)
              </h2>
              <p className="text-xs text-slate-400">
                مثال: من 01:00 إلى 14:00 — يحلل النظام هذا المقطع فقط ويحتفظ بالتوقيت الأصلي.
              </p>
            </div>
          </div>

          {durationSec > 0 && timeValidation.valid && (
            <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300">
              <Clock className="h-4 w-4" />
              <span>مدة المقطع: {formatTimeMMSS(endTimeSec - startTimeSec)}</span>
            </div>
          )}
        </div>

        {/* Visual Timeline Track */}
        <div className="space-y-3 rounded-xl border border-slate-800 bg-obsidian-950/70 p-4">
          <div className="flex items-center justify-between text-xs font-mono text-slate-400">
            <span>00:00</span>
            <span className="text-emerald-400 font-bold">
              موضع التشغيل الحالي: {formatTimeMMSS(currentPlaySec)}
            </span>
            <span>{formatTimeMMSS(durationSec)}</span>
          </div>

          <div className="relative h-4 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="absolute top-0 bottom-0 bg-emerald-500/75"
              style={{
                insetInlineStart: `${Math.min(100, Math.max(0, startPercent))}%`,
                width: `${Math.max(0, Math.min(100 - startPercent, endPercent - startPercent))}%`,
              }}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            {/* Start Slider + Input */}
            <div className="space-y-2 rounded-xl border border-slate-800 bg-obsidian-900/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-200">بداية التحليل (دقيقة:ثانية)</label>
                <input
                  type="text"
                  value={startText}
                  onChange={(e) => setStartText(e.target.value)}
                  onBlur={handleStartInputBlur}
                  dir="ltr"
                  className="w-24 rounded-lg border border-slate-700 bg-obsidian-950 px-2.5 py-1 text-center font-mono text-sm text-emerald-300 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(1, durationSec)}
                value={startTimeSec}
                disabled={durationSec <= 0}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  const nextEnd = val >= endTimeSec ? Math.min(durationSec, val + 1) : endTimeSec;
                  syncWindow(val, nextEnd);
                }}
                className="w-full pitch-slider"
              />
              <button
                type="button"
                disabled={!videoRef.current || durationSec <= 0}
                onClick={() => {
                  const cur = Math.floor(videoRef.current?.currentTime || 0);
                  const nextEnd = cur >= endTimeSec ? Math.min(durationSec, cur + 10) : endTimeSec;
                  syncWindow(cur, nextEnd);
                }}
                className="text-[11px] font-semibold text-emerald-400 hover:underline disabled:opacity-40"
              >
                تعيين من موضع الفيديو الحالي ({formatTimeMMSS(currentPlaySec)})
              </button>
            </div>

            {/* End Slider + Input */}
            <div className="space-y-2 rounded-xl border border-slate-800 bg-obsidian-900/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-200">نهاية التحليل (دقيقة:ثانية)</label>
                <input
                  type="text"
                  value={endText}
                  onChange={(e) => setEndText(e.target.value)}
                  onBlur={handleEndInputBlur}
                  dir="ltr"
                  className="w-24 rounded-lg border border-slate-700 bg-obsidian-950 px-2.5 py-1 text-center font-mono text-sm text-emerald-300 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <input
                type="range"
                min={1}
                max={Math.max(1, durationSec)}
                value={endTimeSec}
                disabled={durationSec <= 0}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  const nextStart = val <= startTimeSec ? Math.max(0, val - 1) : startTimeSec;
                  syncWindow(nextStart, val);
                }}
                className="w-full pitch-slider"
              />
              <button
                type="button"
                disabled={!videoRef.current || durationSec <= 0}
                onClick={() => {
                  const cur = Math.ceil(videoRef.current?.currentTime || 0);
                  const nextStart = cur <= startTimeSec ? Math.max(0, cur - 10) : startTimeSec;
                  syncWindow(nextStart, Math.max(cur, 1));
                }}
                className="text-[11px] font-semibold text-emerald-400 hover:underline disabled:opacity-40"
              >
                تعيين النهاية من موضع الفيديو الحالي
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {!timeValidation.valid && durationSec > 0 ? (
              <span className="text-xs text-rose-400">{timeValidation.error}</span>
            ) : (
              <span className="text-xs text-slate-400">
                سيتم قص واستخراج الأحداث بين {formatTimeMMSS(startTimeSec)} و{" "}
                {formatTimeMMSS(endTimeSec)} فقط.
              </span>
            )}

            {previewUrl && !browserCodecWarning && durationSec > 0 && (
              <div className="flex items-center gap-2">
                {!isPreviewingSegment ? (
                  <button
                    type="button"
                    onClick={handlePlaySegmentPreview}
                    disabled={!timeValidation.valid}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-bold px-3.5 py-2 text-xs disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>معاينة المقطع المحدد</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStopPreview}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 font-bold px-3.5 py-2 text-xs"
                  >
                    <Square className="h-3.5 w-3.5" />
                    <span>إيقاف المعاينة</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Team Selection & Jersey Colors */}
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">
                3. إعداد الفريقين وألوان القمصان واختيار الفريق المستهدف
              </h2>
              <p className="text-xs text-slate-400">
                تساعد الألوان الدقيقة محرك التتبع في المرحلة 2 على منع الخلط بين لاعبي الفريقين.
              </p>
            </div>
          </div>

          <div
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold ${
              kitSeparation.level === "high"
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                : kitSeparation.level === "medium"
                ? "border-amber-500/35 bg-amber-500/10 text-amber-300"
                : "border-rose-500/40 bg-rose-500/10 text-rose-300"
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>ثقة فصل الألوان التقديرية: {kitSeparation.score}%</span>
          </div>
        </div>

        {kitSeparation.level === "low" && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>
              ألوان قمصان الفريقين متقاربة جداً! يرجى اختيار لون ثانوي مميز لتقليل احتمال الخلط
              بين اللاعبين.
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Team One Card */}
          <div
            onClick={() => setSelectedTeam("team_one")}
            className={`rounded-2xl border p-4 space-y-4 cursor-pointer transition-all ${
              selectedTeam === "team_one"
                ? "border-emerald-500 bg-emerald-500/5 shadow-lg shadow-emerald-950/30"
                : "border-slate-800 bg-obsidian-950/60 hover:border-slate-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-white">الفريق الأول</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  selectedTeam === "team_one"
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {selectedTeam === "team_one" ? "مختار للتحليل ✓" : "اضغط للاختيار"}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">اسم الفريق الأول</label>
              <input
                type="text"
                required
                value={teamOneName}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setTeamOneName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">لون القميص الأساسي</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={teamOneColor}
                    onChange={(e) => setTeamOneColor(e.target.value)}
                    className="h-7 w-10 rounded border border-slate-700 bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-slate-300">{teamOneColor}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {KIT_SWATCHES.map((swatch) => (
                  <button
                    key={`t1-${swatch.hex}`}
                    type="button"
                    title={swatch.label}
                    onClick={() => setTeamOneColor(swatch.hex)}
                    className={`h-6 w-6 rounded-full border-2 transition-transform ${
                      teamOneColor.toLowerCase() === swatch.hex
                        ? "border-emerald-400 scale-110"
                        : "border-white/25"
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-400">لون ثانوي / الشورت</span>
                <input
                  type="color"
                  value={teamOneSecondaryColor}
                  onChange={(e) => setTeamOneSecondaryColor(e.target.value)}
                  className="h-6 w-9 rounded border border-slate-700 bg-transparent cursor-pointer"
                />
              </div>
            </div>
          </div>

          {/* Team Two Card */}
          <div
            onClick={() => setSelectedTeam("team_two")}
            className={`rounded-2xl border p-4 space-y-4 cursor-pointer transition-all ${
              selectedTeam === "team_two"
                ? "border-emerald-500 bg-emerald-500/5 shadow-lg shadow-emerald-950/30"
                : "border-slate-800 bg-obsidian-950/60 hover:border-slate-700"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-white">الفريق الثاني</span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  selectedTeam === "team_two"
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {selectedTeam === "team_two" ? "مختار للتحليل ✓" : "اضغط للاختيار"}
              </span>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">اسم الفريق الثاني</label>
              <input
                type="text"
                required
                value={teamTwoName}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setTeamTwoName(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">لون القميص الأساسي</span>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={teamTwoColor}
                    onChange={(e) => setTeamTwoColor(e.target.value)}
                    className="h-7 w-10 rounded border border-slate-700 bg-transparent cursor-pointer"
                  />
                  <span className="font-mono text-slate-300">{teamTwoColor}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {KIT_SWATCHES.map((swatch) => (
                  <button
                    key={`t2-${swatch.hex}`}
                    type="button"
                    title={swatch.label}
                    onClick={() => setTeamTwoColor(swatch.hex)}
                    className={`h-6 w-6 rounded-full border-2 transition-transform ${
                      teamTwoColor.toLowerCase() === swatch.hex
                        ? "border-emerald-400 scale-110"
                        : "border-white/25"
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-400">لون ثانوي / الشورت</span>
                <input
                  type="color"
                  value={teamTwoSecondaryColor}
                  onChange={(e) => setTeamTwoSecondaryColor(e.target.value)}
                  className="h-6 w-9 rounded border border-slate-700 bg-transparent cursor-pointer"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Match Metadata, Analysis Type & Scope */}
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 sm:p-6 space-y-5">
        <h2 className="text-base font-extrabold text-white">
          4. بيانات المباراة ونوع التحليل ونطاق اللاعبين
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              اسم / عنوان المباراة *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: مولودية الجزائر ضد شباب بلوزداد — الشوط الأول"
              className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              تاريخ المباراة (اختياري)
            </label>
            <input
              type="date"
              value={matchDate}
              onChange={(e) => setMatchDate(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              المسابقة / الفئة (اختياري)
            </label>
            <input
              type="text"
              value={competition}
              onChange={(e) => setCompetition(e.target.value)}
              placeholder="مثال: الرابطة المحترفة الأولى / فئة أقل من 19 سنة"
              className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              ملاحظات المدرب الأولية (اختياري)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: التركيز على الضغط العالي في أول 15 دقيقة"
              className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
        </div>

        {/* Analysis Types */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-300">نوع التحليل المطلوب</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {ANALYSIS_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setAnalysisType(opt.id);
                  if (opt.id === "individual") setTargetScope("single_player");
                }}
                className={`text-start rounded-xl border p-3.5 transition-all ${
                  analysisType === opt.id
                    ? "border-emerald-500 bg-emerald-500/10"
                    : "border-slate-800 bg-obsidian-950/70 hover:border-slate-700"
                }`}
              >
                <p className="text-sm font-bold text-white">{opt.title}</p>
                <p className="text-xs text-slate-400 mt-1">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Target Players Scope */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-300">نطاق اللاعبين</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTargetScope("all_players")}
                className={`rounded-xl border py-2.5 px-3 text-xs font-bold ${
                  targetScope === "all_players"
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                    : "border-slate-700 bg-obsidian-950 text-slate-300"
                }`}
              >
                جميع لاعبي الفريق المختار
              </button>
              <button
                type="button"
                onClick={() => setTargetScope("single_player")}
                className={`rounded-xl border py-2.5 px-3 text-xs font-bold ${
                  targetScope === "single_player"
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                    : "border-slate-700 bg-obsidian-950 text-slate-300"
                }`}
              >
                لاعب محدد
              </button>
            </div>
          </div>

          {targetScope === "single_player" && (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                وصف أو رقم اللاعب المستهدف (معطى من المدرب)
              </label>
              <input
                type="text"
                value={targetPlayerLabel}
                onChange={(e) => setTargetPlayerLabel(e.target.value)}
                placeholder="مثال: رقم 10 أو الظهير الأيمن"
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
          )}
        </div>
      </section>

      {/* Submit */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-2xl border border-emerald-500/25 bg-obsidian-900/95 p-5">
        <div className="text-xs text-slate-300 space-y-1">
          <p className="font-bold text-white">ملخص التجهيز قبل الحفظ:</p>
          <p>
            الفريق المختار:{" "}
            <span className="text-emerald-400 font-bold">
              {selectedTeam === "team_one" ? teamOneName : teamTwoName}
            </span>{" "}
            · الفترة:{" "}
            <span className="font-mono text-emerald-300">
              {formatTimeMMSS(startTimeSec)} → {formatTimeMMSS(endTimeSec)}
            </span>
          </p>
        </div>

        <button
          type="submit"
          disabled={submitting || !file || !timeValidation.valid}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold px-7 py-3 text-sm transition-colors"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>
            {submitting
              ? uploadStatus === "uploading"
                ? `جارٍ الرفع (${uploadProgress}%)...`
                : "جارٍ حفظ المباراة..."
              : "حفظ المباراة وتجهيز التحليل"}
          </span>
        </button>
      </div>
    </form>
  );
}
