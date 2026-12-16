import React from "react";
import { notFound } from "next/navigation";
import { AssistantPanel } from "@/components/AssistantPanel";
import { ReportToolbar } from "@/components/ReportToolbar";
import { buildAnalysisReport } from "@/lib/analysis-engine";
import { ANALYSIS_TYPE_LABELS } from "@/lib/i18n";
import { getCurrentUser } from "@/lib/auth";
import {
  getMatchById,
  getTrackingResultForJob,
  listAnalysisReports,
  listPlayers,
} from "@/lib/repository";
import { formatTimeMMSS } from "@/lib/time";
import type { AnalysisReportPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

const SEVERITY_LABEL: Record<string, string> = {
  positive: "إيجابي",
  attention: "يحتاج انتباهاً",
  info: "معلومة",
};

const OCR_STATE_LABEL: Record<string, string> = {
  read: "مقروء",
  uncertain: "غير مؤكد",
  failed: "لم يُقرأ",
  unavailable: "محرك غير متاح",
};

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-base font-extrabold text-white border-b border-emerald-500/25 pb-2 mb-3 print-break">
      {children}
    </h3>
  );
}

export default async function MatchReportPage({
  params,
}: {
  params: Promise<{ id: string; jobId: string }>;
}) {
  const { id, jobId } = await params;
  const user = await getCurrentUser();
  if (!user) {
    // Redirect handled by middleware-free pattern: reuse login redirect
    const { redirect } = await import("next/navigation");
    redirect("/login");
  }

  const match = getMatchById(id, user!.id);
  if (!match) notFound();
  const job = match.jobs.find((j) => j.id === jobId);
  if (!job) notFound();

  const tracking = getTrackingResultForJob(job.id, user!.id);
  if (!tracking) {
    const { redirect } = await import("next/navigation");
    redirect(`/matches/${match.id}`);
  }

  const players = listPlayers(user!.id, match.id);
  const saved = listAnalysisReports(user!.id, match.id, job.id);
  const savedByType = new Map(saved.map((r) => [r.reportType, r.payload]));

  const engineInput = { match, job, tracking: tracking!, players };
  const teamPayload: AnalysisReportPayload =
    savedByType.get("team") || buildAnalysisReport(engineInput, "team");
  const tacticalPayload: AnalysisReportPayload =
    savedByType.get("tactical") || buildAnalysisReport(engineInput, "tactical");
  const gkPayload: AnalysisReportPayload | null =
    savedByType.get("goalkeeper") ||
    (players.some((p) => p.position.includes("حارس"))
      ? buildAnalysisReport(engineInput, "goalkeeper")
      : null);
  const individualPayload: AnalysisReportPayload | null =
    savedByType.get("individual") || null;

  const windowLabel = `${formatTimeMMSS(job.startTimeSec)} → ${formatTimeMMSS(job.endTimeSec)}`;
  const ocrReads = tracking!.tracks.filter((t) => t.jerseyOcr?.state === "read");
  const uncertainCases = tracking!.uncertainCases || [];
  const teamName = job.selectedTeam === "team_one" ? match.teamOneName : match.teamTwoName;

  const generatedAt = new Date().toLocaleString("ar-DZ", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // Stage 6: annotated stills captured by the visual studio (saved with reports)
  const seenEvidence = new Set<string>();
  const visualEvidence = [...(teamPayload.visualEvidence || []), ...(tacticalPayload.visualEvidence || [])].filter(
    (ev) => {
      const key = `${ev.t}-${ev.label}`;
      if (seenEvidence.has(key)) return false;
      seenEvidence.add(key);
      return typeof ev.imageDataUrl === "string" && ev.imageDataUrl.startsWith("data:image/");
    }
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <ReportToolbar matchId={match.id} matchTitle={match.title} />

      <AssistantPanel
        matchId={match.id}
        jobId={job.id}
        windowLabel={windowLabel}
      />

      {/* ================= PRINTABLE DOCUMENT ================= */}
      <article className="report-print rounded-2xl border border-slate-800 bg-obsidian-900/95 p-6 sm:p-8 space-y-8">
        {/* Header */}
        <header className="space-y-3 border-b-2 border-emerald-500/40 pb-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <p className="text-xs font-bold text-emerald-400 tracking-wide">
                AI FOOTBALL ANALYZER DZ — منصة التحليل الفني والتكتيكي بالذكاء الاصطناعي
              </p>
              <h1 className="text-2xl font-extrabold text-white mt-1">
                تقرير تحليل مباراة: {match.title}
              </h1>
            </div>
            <div className="text-left text-xs text-slate-400 space-y-0.5">
              <p>تاريخ الإصدار: {generatedAt}</p>
              <p>نوع التحليل: {ANALYSIS_TYPE_LABELS[job.analysisType] || job.analysisType}</p>
              <p className="font-mono">الفريق المختار: {teamName}</p>
            </div>
          </div>

          {/* Match meta table */}
          <table className="w-full text-xs border border-slate-700">
            <tbody>
              <tr className="border-b border-slate-700">
                <td className="p-2 font-bold bg-obsidian-950/60 w-32">النطاق الزمني</td>
                <td className="p-2 font-mono">{windowLabel} (الأصلية في المباراة)</td>
                <td className="p-2 font-bold bg-obsidian-950/60 w-32">الملف</td>
                <td className="p-2">
                  {match.videoFilename} · {match.videoFormat}
                </td>
              </tr>
              <tr className="border-b border-slate-700">
                <td className="p-2 font-bold bg-obsidian-950/60">الفريق الأول</td>
                <td className="p-2">
                  <span
                    className="inline-block h-3 w-3 rounded border border-white/40 align-middle ml-1.5"
                    style={{ backgroundColor: match.teamOneColor }}
                  />
                  {match.teamOneName}
                </td>
                <td className="p-2 font-bold bg-obsidian-950/60">الفريق الثاني</td>
                <td className="p-2">
                  <span
                    className="inline-block h-3 w-3 rounded border border-white/40 align-middle ml-1.5"
                    style={{ backgroundColor: match.teamTwoColor }}
                  />
                  {match.teamTwoName}
                </td>
              </tr>
              <tr>
                <td className="p-2 font-bold bg-obsidian-950/60">محرك المعالجة</td>
                <td className="p-2 font-mono">
                  {tracking!.trackerEngine} · {tracking!.modelName} · {tracking!.ocrEngine || "—"}
                </td>
                <td className="p-2 font-bold bg-obsidian-950/60">الإطارات</td>
                <td className="p-2 font-mono">
                  {tracking!.framesProcessed} إطار · {tracking!.totalPlayerTracks} مسار
                </td>
              </tr>
            </tbody>
          </table>
        </header>

        {/* Executive summary */}
        <section className="print-keep rounded-xl border border-emerald-500/25 bg-obsidian-950/60 p-4">
          <p className="text-[11px] font-extrabold text-emerald-400 mb-1.5">الملخص التنفيذي</p>
          <p className="text-sm leading-7 text-slate-200">{teamPayload.summary}</p>
        </section>

        {/* Key metrics */}
        <section>
          <SectionTitle>أبرز المؤشرات المحسوبة (تحليل الفريق)</SectionTitle>
          <div className="grid grid-cols-2 sm:grid-cols-3 print-grid-4 gap-3">
            {teamPayload.metrics.map((m) => (
              <div key={m.label} className="rounded-lg border border-slate-700 bg-obsidian-950/60 p-3">
                <p className="text-[10px] text-slate-400">{m.label}</p>
                <p className="text-lg font-extrabold text-white tabular-nums">{m.value}</p>
                {m.hint && <p className="text-[9px] text-slate-500">{m.hint}</p>}
              </div>
            ))}
          </div>
        </section>

        {/* Findings with evidence */}
        <section>
          <SectionTitle>الملاحظات الفنية المستندة إلى الأدلة</SectionTitle>
          <div className="space-y-3">
            {teamPayload.findings.map((f) => (
              <div key={f.id} className="print-keep rounded-lg border border-slate-700 bg-obsidian-950/50 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <p className="text-sm font-extrabold text-white">{f.title}</p>
                  <span className="text-[10px] font-bold border border-slate-600 rounded-full px-2 py-0.5">
                    {SEVERITY_LABEL[f.severity]} · {f.metricLabel}: {f.metricValue}
                  </span>
                </div>
                <p className="text-xs leading-6 text-slate-300">{f.detail}</p>
                {f.evidence.length > 0 && (
                  <p className="text-[10px] font-mono text-emerald-400">
                    أدلة: {f.evidence.map((e) => `${formatTimeMMSS(e.t)} (${e.label})`).join(" · ")}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Tactical shape */}
        <section>
          <SectionTitle>الشكل التكتيكي وانشغال المناطق</SectionTitle>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              {tacticalPayload.findings
                .filter((f) => ["shape-comparison", "zone-occupancy"].includes(f.id))
                .map((f) => (
                  <div key={f.id} className="print-keep rounded-lg border border-slate-700 bg-obsidian-950/50 p-3.5 space-y-1.5">
                    <p className="text-sm font-extrabold text-white">{f.title}</p>
                    <p className="text-xs leading-6 text-slate-300">{f.detail}</p>
                  </div>
                ))}
            </div>
            <table className="w-full text-xs border border-slate-700">
              <thead>
                <tr className="bg-obsidian-950/70 border-b border-slate-700">
                  <th className="p-2 text-start">المنطقة (داخل الإطار)</th>
                  <th className="p-2 text-start">{match.teamOneName}</th>
                  <th className="p-2 text-start">{match.teamTwoName}</th>
                </tr>
              </thead>
              <tbody>
                {tacticalPayload.zones.map((z) => (
                  <tr key={z.zone} className="border-b border-slate-800">
                    <td className="p-2">{z.zone}</td>
                    <td className="p-2 font-mono">{Math.round(z.teamOnePct * 100)}%</td>
                    <td className="p-2 font-mono">{Math.round(z.teamTwoPct * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Stage 3 OCR evidence */}
        <section>
          <SectionTitle>قراءات أرقام القمصان وحالات عدم اليقين (المرحلة 3)</SectionTitle>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <table className="w-full text-xs border border-slate-700">
              <thead>
                <tr className="bg-obsidian-950/70 border-b border-slate-700">
                  <th className="p-2 text-start">المسار</th>
                  <th className="p-2 text-start">الرقم</th>
                  <th className="p-2 text-start">الثقة</th>
                  <th className="p-2 text-start">الحالة</th>
                </tr>
              </thead>
              <tbody>
                {tracking!.tracks.slice(0, 14).map((t) => (
                  <tr key={t.trackId} className="border-b border-slate-800">
                    <td className="p-2 font-mono">#{t.trackId}</td>
                    <td className="p-2 font-mono">
                      {t.jerseyOcr?.number !== null && t.jerseyOcr?.number !== undefined
                        ? t.jerseyOcr.number
                        : "—"}
                    </td>
                    <td className="p-2 font-mono">
                      {Math.round((t.jerseyOcr?.confidence || 0) * 100)}%
                    </td>
                    <td className="p-2">
                      {OCR_STATE_LABEL[t.jerseyOcr?.state || "unavailable"]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-2 text-xs">
              <p className="font-extrabold text-white">
                مقروءة بثقة: {ocrReads.length} · حالات مراجعة: {uncertainCases.length}
              </p>
              {uncertainCases.slice(0, 8).map((c) => (
                <p key={c.trackId} className="border border-amber-500/30 rounded-lg px-3 py-1.5">
                  <span className="font-mono font-bold">#{c.trackId}</span> —{" "}
                  {c.reasons
                    .map((r) =>
                      r === "team_unclassified"
                        ? "فريق غير مصنّف"
                        : r === "ocr_uncertain"
                        ? "قراءة غير مؤكدة"
                        : r === "ocr_failed"
                        ? "تعذّرت القراءة"
                        : "محرك OCR غير متاح"
                    )
                    .join(" · ")}
                </p>
              ))}
              <p className="text-[10px] text-slate-400">
                الأرقام اليدوية المعتمدة من المدرب هي المرجع النهائي وتسجل في جدول اللاعبين أدناه.
              </p>
            </div>
          </div>
        </section>

        {/* Involvement ranking */}
        {teamPayload.involvement.length > 0 && (
          <section>
            <SectionTitle>ترتيب القرب من الكرة داخل النطاق</SectionTitle>
            <table className="w-full text-xs border border-slate-700">
              <thead>
                <tr className="bg-obsidian-950/70 border-b border-slate-700">
                  <th className="p-2 text-start">#</th>
                  <th className="p-2 text-start">اللاعب / المسار</th>
                  <th className="p-2 text-start">الفريق</th>
                  <th className="p-2 text-start">لحظات القرب</th>
                  <th className="p-2 text-start">الحصة</th>
                  <th className="p-2 text-start">أدلة توقيتية</th>
                </tr>
              </thead>
              <tbody>
                {teamPayload.involvement.map((row, idx) => (
                  <tr key={row.trackId} className="border-b border-slate-800">
                    <td className="p-2 font-mono">{idx + 1}</td>
                    <td className="p-2 font-bold">
                      {row.playerName || `المسار #${row.trackId}`}
                      {row.jerseyNumber !== null && (
                        <span className="font-mono"> #{row.jerseyNumber}</span>
                      )}
                    </td>
                    <td className="p-2">
                      {row.teamSide === "team_one"
                        ? match.teamOneName
                        : row.teamSide === "team_two"
                        ? match.teamTwoName
                        : "غير مؤكد"}
                    </td>
                    <td className="p-2 font-mono">{row.proximityEvents}</td>
                    <td className="p-2 font-mono">{Math.round(row.sharePct * 100)}%</td>
                    <td className="p-2 font-mono text-[10px]">
                      {row.evidenceTimes.slice(0, 4).map(formatTimeMMSS).join(" · ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Individual / GK sections when available */}
        {individualPayload && (
          <section>
            <SectionTitle>التحليل الفردي (من التقرير المحفوظ)</SectionTitle>
            <div className="space-y-2 text-xs">
              <p className="text-slate-300 leading-6">{individualPayload.summary}</p>
              {individualPayload.findings.map((f) => (
                <p key={f.id} className="border border-slate-700 rounded-lg p-3">
                  <strong>{f.title}:</strong> {f.detail}
                </p>
              ))}
            </div>
          </section>
        )}

        {gkPayload && (
          <section>
            <SectionTitle>تحليل حراس المرمى</SectionTitle>
            <div className="space-y-2 text-xs">
              <p className="text-slate-300 leading-6">{gkPayload.summary}</p>
              {gkPayload.findings.map((f) => (
                <p key={f.id} className="border border-slate-700 rounded-lg p-3">
                  <strong>{f.title}:</strong> {f.detail}
                </p>
              ))}
            </div>
          </section>
        )}

        {/* Roster */}
        <section>
          <SectionTitle>سجل لاعبي المباراة (كما يراه المدرب)</SectionTitle>
          {players.length === 0 ? (
            <p className="text-xs text-slate-400">
              لم يُسجَّل أي لاعب — لا يخترع التقرير أسماء أو أرقاماً غير موجودة.
            </p>
          ) : (
            <table className="w-full text-xs border border-slate-700">
              <thead>
                <tr className="bg-obsidian-950/70 border-b border-slate-700">
                  <th className="p-2 text-start">الرقم</th>
                  <th className="p-2 text-start">الاسم</th>
                  <th className="p-2 text-start">الفريق</th>
                  <th className="p-2 text-start">المركز</th>
                  <th className="p-2 text-start">مسارات مرتبطة</th>
                  <th className="p-2 text-start">حالة الرقم</th>
                </tr>
              </thead>
              <tbody>
                {players.map((p) => (
                  <tr key={p.id} className="border-b border-slate-800">
                    <td className="p-2 font-mono font-bold">
                      {p.jerseyNumber !== null ? p.jerseyNumber : "—"}
                    </td>
                    <td className="p-2">{p.playerName}</td>
                    <td className="p-2">
                      {p.teamSide === "team_one" ? match.teamOneName : match.teamTwoName}
                    </td>
                    <td className="p-2">{p.position}</td>
                    <td className="p-2 font-mono">
                      {(p.trackerIds || []).map((t) => `#${t}`).join(", ") || "—"}
                    </td>
                    <td className="p-2">
                      {p.verifiedByCoach ? "معتمد يدوياً" : "من OCR (بانتظار الاعتماد)"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* Keyframes evidence gallery */}
        {tracking!.keyframes.length > 0 && (
          <section>
            <SectionTitle>لقطات التحقق البصرية بالتوقيت الأصلي</SectionTitle>
            <div className="grid grid-cols-2 sm:grid-cols-3 print-grid-3 gap-3">
              {tracking!.keyframes.map((kf) => (
                <figure key={kf.filename} className="border border-slate-700 rounded-lg overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/jobs/${job.id}/frames/${kf.filename}`}
                    alt={`Frame ${kf.timestampLabel}`}
                    className="w-full h-32 object-cover bg-black"
                    loading="lazy"
                  />
                  <figcaption className="text-[10px] p-2 font-mono">
                    {kf.timestampLabel} · لاعبون: {kf.playersCount} · الكرة:{" "}
                    {kf.ballDetected ? "مرصودة" : "غير ظاهرة"}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* Stage 6: annotated visual evidence stills */}
        {visualEvidence.length > 0 && (
          <section>
            <SectionTitle>لقطات معلّمة من محرك الرسم البصري (المرحلة 6)</SectionTitle>
            <div className="grid grid-cols-2 print-grid-3 gap-3">
              {visualEvidence.map((ev, i) => (
                <figure
                  key={`${ev.t}-${i}`}
                  className="print-keep border border-slate-700 rounded-lg overflow-hidden"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={ev.imageDataUrl}
                    alt={ev.label}
                    className="w-full h-auto bg-black"
                    loading="lazy"
                  />
                  <figcaption className="text-[10px] p-2 font-mono">
                    {formatTimeMMSS(ev.t)} · {ev.label} — مرسومة فوق لقطة عينة مرصودة
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* Credibility rules */}
        <section className="print-keep rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
          <p className="text-xs font-extrabold text-amber-200">
            قواعد المصداقية المطبّقة على هذا التقرير
          </p>
          <ul className="text-[11px] space-y-1 text-slate-300 list-disc pr-5">
            {teamPayload.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
            <li>لا يتضمن هذا التقرير أي إحصائية لم تُحسب من إطارات الفيديو داخل النطاق المذكور.</li>
            <li>
              التوقيتات المرجعية هي توقيتات المباراة الأصلية المحفوظة دون إزاحة (start/end_time_sec).
            </li>
          </ul>
        </section>

        {/* Footer */}
        <footer className="border-t border-slate-700 pt-3 flex items-center justify-between text-[10px] text-slate-500 font-mono">
          <span>
            {teamPayload.engineVersion} · أُنشئ من {tracking!.framesProcessed} إطاراً عبر{" "}
            {tracking!.trackerEngine}
          </span>
          <span>AI FOOTBALL ANALYZER DZ · تقرير مُولَّد آلياً من معالجة الفيديو</span>
        </footer>
      </article>
    </div>
  );
}
