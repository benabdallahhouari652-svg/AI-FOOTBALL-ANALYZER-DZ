"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  FileText,
  Loader2,
  Play,
  Printer,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { formatTimeMMSS } from "@/lib/time";
import type {
  AnalysisJobRecord,
  AnalysisReportPayload,
  AnalysisReportRecord,
  MatchWithJobs,
  PlayerRecord,
  ReportType,
  ReportVisualEvidence,
  TrackingResultRecord,
} from "@/lib/types";
import type { StudioCaptureHandle } from "./VisualAnalysisStudio";

interface AnalysisReportPanelProps {
  match: MatchWithJobs;
  jobs: AnalysisJobRecord[];
  initialResults: Record<string, TrackingResultRecord>;
  players: PlayerRecord[];
  onJumpToTimestamp: (sec: number) => void;
  visualCaptureRef?: React.MutableRefObject<StudioCaptureHandle | null>;
}

const REPORT_TABS: Array<{ id: ReportType; label: string }> = [
  { id: "team", label: "تحليل الفريق" },
  { id: "tactical", label: "التحليل التكتيكي" },
  { id: "individual", label: "التحليل الفردي" },
  { id: "goalkeeper", label: "تحليل حراس المرمى" },
];

const SEVERITY_STYLE: Record<string, string> = {
  positive: "border-emerald-500/30 bg-emerald-500/5",
  attention: "border-amber-500/30 bg-amber-500/5",
  info: "border-slate-700 bg-obsidian-950/70",
};

const SEVERITY_LABEL: Record<string, string> = {
  positive: "إيجابي",
  attention: "يحتاج انتباهاً",
  info: "معلومة",
};

export function AnalysisReportPanel({
  match,
  jobs,
  initialResults,
  players,
  onJumpToTimestamp,
  visualCaptureRef,
}: AnalysisReportPanelProps) {
  const jobsWithResult = jobs.filter((j) => initialResults[j.id]);
  const [selectedJobId, setSelectedJobId] = useState(jobsWithResult[0]?.id || "");
  const [reportType, setReportType] = useState<ReportType>("team");
  const [targetPlayerId, setTargetPlayerId] = useState("");
  const [report, setReport] = useState<AnalysisReportPayload | null>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [visualEvidence, setVisualEvidence] = useState<ReportVisualEvidence[]>([]);
  const [capturingStills, setCapturingStills] = useState(false);

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || jobsWithResult[0] || null;
  const hasTracking = selectedJob ? Boolean(initialResults[selectedJob.id]) : false;

  useEffect(() => {
    if (!selectedJobId && jobsWithResult[0]) setSelectedJobId(jobsWithResult[0].id);
  }, [jobsWithResult, selectedJobId]);

  useEffect(() => {
    if (!selectedJob) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/matches/${match.id}/analysis?jobId=${selectedJob.id}`,
          { cache: "no-store" }
        );
        if (!res.ok || !active) return;
        const data = (await res.json()) as { reports: AnalysisReportRecord[] };
        const forType = data.reports.find(
          (r) =>
            r.reportType === reportType &&
            (reportType !== "individual" || !targetPlayerId || r.targetPlayerId === targetPlayerId)
        );
        if (active) setReport(forType?.payload || null);
      } catch {
        /* transient */
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedJob?.id, reportType, targetPlayerId, match.id]);

  async function handleGenerate() {
    if (!selectedJob) return;
    setError(null);
    setGenerating(true);
    try {
      const res = await fetch(`/api/matches/${match.id}/analysis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId: selectedJob.id,
          reportType,
          targetPlayerId: reportType === "individual" ? targetPlayerId || null : null,
          visualEvidence: visualEvidence.length ? visualEvidence : undefined,
        }),
      });
      const data = (await res.json()) as {
        report?: AnalysisReportRecord;
        error?: string;
      };
      if (!res.ok || !data.report) {
        setError(data.error || "تعذر إنشاء التقرير.");
        return;
      }
      setReport(data.report.payload);
    } finally {
      setGenerating(false);
    }
  }

  /** Stage 6: capture annotated stills (real frame + engine overlays) from the studio. */
  async function handleCaptureStills() {
    const tracking = selectedJob ? initialResults[selectedJob.id] : null;
    if (!tracking || !visualCaptureRef?.current) return;
    setCapturingStills(true);
    setError(null);
    try {
      const snaps = tracking.frameSnapshots || [];
      const times: number[] = [];
      const firstEvidence = report?.findings
        .flatMap((f) => f.evidence.map((ev) => ev.t))
        .sort((a, b) => a - b)[0];
      if (typeof firstEvidence === "number") times.push(firstEvidence);
      if (snaps.length) {
        const picks = Math.min(3, snaps.length);
        for (let i = 0; i < picks; i++) {
          const idx = Math.floor((i * (snaps.length - 1)) / Math.max(1, picks - 1));
          times.push(snaps[idx].t);
        }
      }
      if (!times.length) {
        times.push((selectedJob?.startTimeSec || 0) + 1);
      }
      const unique = [...new Set(times.map((t) => Math.round(t * 10) / 10))].slice(0, 4);
      const captured: ReportVisualEvidence[] = [];
      for (const t of unique) {
        const url = await visualCaptureRef.current?.capture(t);
        if (url) {
          captured.push({
            t,
            label: `لقطة معلّمة عند ${formatTimeMMSS(t)}`,
            imageDataUrl: url,
          });
        }
      }
      if (!captured.length) {
        setError(
          "تعذر التقاط لقطات — تأكد من وجود نتائج تتبّع وأن مشغّل الفيديو في الاستوديو جاهز."
        );
        return;
      }
      setVisualEvidence(captured);
    } finally {
      setCapturingStills(false);
    }
  }

  if (jobs.length === 0) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 text-center space-y-2">
        <BarChart3 className="h-6 w-6 text-slate-500 mx-auto" />
        <p className="text-sm font-bold text-slate-200">
          محرك التحليل الفني والتكتيكي (المرحلة 4) يعمل على المهام المُعالَجة
        </p>
        <p className="text-xs text-slate-400">أضف نطاق تحليل وشغّل التتبع أولاً.</p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-emerald-500/25 bg-obsidian-900/95 p-5 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
          <BarChart3 className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-white">
            محرك التحليل الفني والتكتيكي والفردي وحراس المرمى (المرحلة 4)
          </h3>
          <p className="text-xs text-slate-400">
            كل مؤشر محسوب من إطارات التتبع داخل النطاق الزمني فقط، وكل ملاحظة مربوطة بلقطة وتوقيت
            للتحقق المباشر.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Controls */}
      <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2.5">
          {jobsWithResult.length > 0 && (
            <select
              value={selectedJob?.id || ""}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
            >
              {jobsWithResult.map((j) => (
                <option key={j.id} value={j.id}>
                  {formatTimeMMSS(j.startTimeSec)} → {formatTimeMMSS(j.endTimeSec)} (
                  {j.analysisType})
                </option>
              ))}
            </select>
          )}

          <div className="flex flex-wrap gap-1.5 rounded-lg border border-slate-700 bg-obsidian-900 p-1">
            {REPORT_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setReportType(tab.id)}
                className={`rounded-md px-3 py-1.5 text-[11px] font-bold transition-colors ${
                  reportType === tab.id
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {reportType === "individual" && (
            <select
              value={targetPlayerId}
              onChange={(e) => setTargetPlayerId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-obsidian-900 px-3 py-2 text-xs text-white"
            >
              <option value="">— اختر لاعباً من السجل —</option>
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.playerName}
                  {p.jerseyNumber !== null ? ` #${p.jerseyNumber}` : ""} (
                  {p.teamSide === "team_one" ? match.teamOneName : match.teamTwoName})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating || !hasTracking}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold px-4 py-2 text-xs transition-colors"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : report ? (
              <RefreshCw className="h-3.5 w-3.5" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            <span>{report ? "إعادة توليد التقرير" : "توليد التقرير من البيانات"}</span>
          </button>

          {hasTracking && visualCaptureRef && (
            <button
              type="button"
              onClick={handleCaptureStills}
              disabled={capturingStills}
              className="inline-flex items-center gap-1.5 rounded-xl border border-pink-500/40 bg-pink-500/15 hover:bg-pink-500/25 disabled:opacity-50 text-pink-200 font-bold px-4 py-2 text-xs"
            >
              {capturingStills ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-3.5 w-3.5" />
              )}
              <span>التقاط لقطات معلّمة ({visualEvidence.length})</span>
            </button>
          )}

          {selectedJob && hasTracking && (
            <Link
              href={`/matches/${match.id}/report/${selectedJob.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 font-bold px-4 py-2 text-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>صفحة التقرير والمساعد (PDF)</span>
            </Link>
          )}
        </div>

        {!hasTracking && (
          <p className="text-[11px] text-amber-300">
            هذه المهمة لا تملك نتائج تتبع بعد — شغّل الكشف والتتبع من اللوحة أعلاه قبل توليد التقرير.
          </p>
        )}
      </div>

      {/* Stage 6: captured annotated stills (embedded into the saved report) */}
      {visualEvidence.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-300">
              لقطات معلّمة جاهزة للإدراج ({visualEvidence.length}) — تُحفظ مع التقرير عند التوليد
            </p>
            <button
              type="button"
              onClick={() => setVisualEvidence([])}
              className="text-[11px] text-slate-500 hover:text-rose-300"
            >
              مسح الكل
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {visualEvidence.map((ev, i) => (
              <figure key={i} className="rounded-lg border border-slate-800 overflow-hidden bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={ev.imageDataUrl}
                  alt={ev.label}
                  className="w-full h-auto"
                  loading="lazy"
                />
                <figcaption className="px-2 py-1.5 text-[10px] text-slate-400 font-mono">
                  {ev.label}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}

      {/* Report body */}
      {report ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-emerald-500/20 bg-obsidian-950/70 p-4">
            <p className="text-xs leading-6 text-slate-200">{report.summary}</p>
            <p className="text-[10px] text-slate-500 mt-2 font-mono">
              {report.engineVersion} · {report.generatedFrom.framesProcessed} إطار ·{" "}
              {report.generatedFrom.totalTracks} مسار · {report.generatedFrom.trackerEngine}
              {report.generatedFrom.ocrEngine ? ` · OCR: ${report.generatedFrom.ocrEngine}` : ""}
            </p>
          </div>

          {/* Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {report.metrics.map((m) => (
              <div
                key={m.label}
                className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5"
              >
                <p className="text-[11px] text-slate-400">{m.label}</p>
                <p className="text-lg font-extrabold text-white mt-1 tabular-nums">{m.value}</p>
                {m.hint && <p className="text-[10px] text-slate-500 mt-0.5">{m.hint}</p>}
              </div>
            ))}
          </div>

          {/* Findings */}
          <div className="space-y-3">
            <h4 className="text-sm font-extrabold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              الملاحظات المستندة إلى الأدلة ({report.findings.length})
            </h4>
            {report.findings.map((f) => (
              <div
                key={f.id}
                className={`rounded-xl border p-4 space-y-2 ${SEVERITY_STYLE[f.severity]}`}
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-sm font-extrabold text-white">{f.title}</p>
                  <span className="text-[10px] font-bold rounded-full bg-obsidian-900/80 border border-slate-700 px-2 py-0.5 text-slate-300">
                    {SEVERITY_LABEL[f.severity]} · {f.metricLabel}: {f.metricValue}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-5">{f.detail}</p>
                {f.evidence.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {f.evidence.map((e, i) => (
                      <button
                        key={`${f.id}-${i}`}
                        type="button"
                        onClick={() => onJumpToTimestamp(e.t)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 px-2 py-1 text-[10px] font-bold font-mono"
                      >
                        {formatTimeMMSS(e.t)} · {e.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Involvement */}
          {report.involvement.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-3">
              <h4 className="text-sm font-extrabold text-white">
                ترتيب القرب من الكرة داخل النطاق
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-[11px] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 px-2 text-start">اللاعب / المسار</th>
                      <th className="py-2 px-2 text-start">الفريق</th>
                      <th className="py-2 px-2 text-start">لحظات القرب</th>
                      <th className="py-2 px-2 text-start">الحصة</th>
                      <th className="py-2 px-2 text-start">أدلة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {report.involvement.map((row) => (
                      <tr key={row.trackId}>
                        <td className="py-2 px-2 font-bold text-white">
                          {row.playerName || `المسار #${row.trackId}`}
                          {row.jerseyNumber !== null && (
                            <span className="font-mono text-sky-300 mr-1">#{row.jerseyNumber}</span>
                          )}
                        </td>
                        <td className="py-2 px-2 text-slate-300">
                          {row.teamSide === "team_one"
                            ? match.teamOneName
                            : row.teamSide === "team_two"
                            ? match.teamTwoName
                            : "غير مؤكد"}
                        </td>
                        <td className="py-2 px-2 font-mono text-slate-200">
                          {row.proximityEvents}
                        </td>
                        <td className="py-2 px-2 font-mono text-emerald-300">
                          {Math.round(row.sharePct * 100)}%
                        </td>
                        <td className="py-2 px-2">
                          <div className="flex flex-wrap gap-1">
                            {row.evidenceTimes.slice(0, 3).map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => onJumpToTimestamp(t)}
                                className="font-mono text-[10px] text-emerald-400 hover:underline"
                              >
                                {formatTimeMMSS(t)}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Zones */}
          {report.zones.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-3">
              <h4 className="text-sm font-extrabold text-white">
                انشغال مناطق إطار الكاميرا (متوسط نسبة اللاعبين)
              </h4>
              <div className="space-y-2">
                {report.zones.map((z) => (
                  <div key={z.zone} className="flex items-center gap-3 text-xs">
                    <span className="w-44 shrink-0 text-slate-300">{z.zone}</span>
                    <div className="flex-1 flex items-center gap-2">
                      <div className="flex-1 h-3 rounded bg-slate-800 overflow-hidden flex">
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.min(100, z.teamOnePct * 100)}%`,
                            backgroundColor: match.teamOneColor,
                          }}
                        />
                        <div
                          className="h-full"
                          style={{
                            width: `${Math.min(100, z.teamTwoPct * 100)}%`,
                            backgroundColor: match.teamTwoColor,
                          }}
                        />
                      </div>
                      <span className="font-mono text-[10px] text-slate-400 w-24">
                        {Math.round(z.teamOnePct * 100)}% / {Math.round(z.teamTwoPct * 100)}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex gap-4 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded" style={{ backgroundColor: match.teamOneColor }} />
                  {match.teamOneName}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded" style={{ backgroundColor: match.teamTwoColor }} />
                  {match.teamTwoName}
                </span>
              </div>
            </div>
          )}

          {/* Caveats */}
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 space-y-1.5">
            <p className="text-xs font-extrabold text-amber-200 flex items-center gap-2">
              <FileText className="h-3.5 w-3.5" />
              ضوابط المصداقية المطبّقة على هذا التقرير
            </p>
            <ul className="text-[11px] text-amber-100/90 space-y-1">
              {report.caveats.map((c) => (
                <li key={c} className="flex items-start gap-2">
                  <span className="h-1 w-1 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-slate-700 bg-obsidian-950/60 p-8 text-center space-y-2">
          <BarChart3 className="h-8 w-8 text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-slate-200">لا يوجد تقرير مولّد لهذا الاختيار بعد</p>
          <p className="text-xs text-slate-400">
            اختر النوع واضغط «توليد التقرير» — سيُبنى من نتائج التتبع الموثقة فقط، دون أي بيانات
            وهمية.
          </p>
        </div>
      )}
    </section>
  );
}
