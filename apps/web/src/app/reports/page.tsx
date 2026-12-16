import React from "react";
import Link from "next/link";
import { FileText, MessageSquare, Printer, Sparkles } from "lucide-react";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { ANALYSIS_TYPE_LABELS } from "@/lib/i18n";
import {
  getTrackingResultsForMatch,
  listAnalysisReports,
  listMatches,
} from "@/lib/repository";
import { formatTimeMMSS } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  return withAuthenticatedShell(({ user }) => {
    const matches = listMatches(user.id);

    const entries = matches.flatMap((match) => {
      const tracking = getTrackingResultsForMatch(match.id, user.id);
      const reports = listAnalysisReports(user.id, match.id);
      return match.jobs
        .filter((job) => tracking[job.id])
        .map((job) => ({
          match,
          job,
          reportCount: reports.filter((r) => r.jobId === job.id).length,
        }));
    });

    return (
      <div className="space-y-6">
        {/* Header */}
        <section className="rounded-2xl border border-emerald-500/20 bg-obsidian-900/90 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-bold text-emerald-300">
              المرحلة 5 · تقارير PDF ومساعد محادثة ذكي
            </span>
            <h2 className="text-xl font-extrabold text-white">
              التقارير الفنية وتصدير PDF والمساعد الذكي
            </h2>
            <p className="text-sm text-slate-300 max-w-2xl">
              كل تقرير يُبنى من نتائج المعالجة البصرية الموثقة للمباراة (المرحلتان 2–4) — باسم
              المباراة والفريق والفترة الزمنية الأصلية واللقطات والتوقيتات — ويمكن تصديره PDF
              بالعربية عبر زر الطباعة، مع مساعد محادثة يجيب من نفس المخرجات فقط.
            </p>
          </div>
          <Link
            href="/matches/new"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2.5 text-xs sm:text-sm shrink-0"
          >
            <FileText className="h-4 w-4" />
            <span>تجهيز تحليل جديد</span>
          </Link>
        </section>

        {/* Feature cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-slate-800 bg-obsidian-900/90 p-4 space-y-2">
            <Printer className="h-5 w-5 text-emerald-400" />
            <p className="text-sm font-extrabold text-white">تقرير PDF عربي احترافي</p>
            <p className="text-xs text-slate-400 leading-5">
              صفحة تقرير كاملة: ملخص، مؤشرات، ملاحظات بالأدلة، جدول OCR، سجل اللاعبين، لقطات التحقق —
              تُصدَّر PDF من المتصفح بتشكيل عربي سليم.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-obsidian-900/90 p-4 space-y-2">
            <Sparkles className="h-5 w-5 text-emerald-400" />
            <p className="text-sm font-extrabold text-white">مساعد مربوط بالأدلة</p>
            <p className="text-xs text-slate-400 leading-5">
              إجابات مستندة حصراً إلى مخرجات المعالجة مع استشهاد بالتوقيتات، وتصريح صريح عند عدم
              توفر البيانات بدل التخمين.
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-obsidian-900/90 p-4 space-y-2">
            <MessageSquare className="h-5 w-5 text-emerald-400" />
            <p className="text-sm font-extrabold text-white">اختياري: نموذج لغوي</p>
            <p className="text-xs text-slate-400 leading-5">
              يعمل المساعد افتراضياً بمحرك محلي دون أي مفاتيح. يمكن ربط مزوّد LLM اختياري عبر
              البيئة (AI_PROVIDER_API_KEY) مع القيود نفسها.
            </p>
          </div>
        </div>

        {/* Available printable reports */}
        <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-extrabold text-white">
              التقارير الجاهزة للتصدير ({entries.length})
            </h3>
            <span className="text-xs text-slate-400">
              المباريات التي اكتمل تحليلها البصري فقط
            </span>
          </div>

          {entries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-700 bg-obsidian-950/60 p-8 text-center space-y-2">
              <FileText className="h-8 w-8 text-slate-500 mx-auto" />
              <p className="text-sm font-bold text-slate-200">
                لا توجد تقارير جاهزة بعد — اكتمل المعالجة أولًا
              </p>
              <p className="text-xs text-slate-400">
                افتح مباراة من «مبارياتي»، شغّل الكشف والتتبع (المرحلة 2)، ثم ولّد التقرير (المرحلة
                4) ليعمل هنا.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {entries.map(({ match, job, reportCount }) => (
                <div
                  key={job.id}
                  className="rounded-xl border border-slate-800 hover:border-emerald-500/40 bg-obsidian-950/70 p-4 space-y-3"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-extrabold text-white">{match.title}</p>
                    <p className="text-xs text-slate-400">
                      {match.teamOneName} ضد {match.teamTwoName} ·{" "}
                      {ANALYSIS_TYPE_LABELS[job.analysisType] || job.analysisType}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs bg-obsidian-800 px-2.5 py-1 rounded-lg text-emerald-300">
                      {formatTimeMMSS(job.startTimeSec)} → {formatTimeMMSS(job.endTimeSec)}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {reportCount > 0 ? `${reportCount} تقرير محفوظ` : "تقرير عند الطلب"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/matches/${match.id}/report/${job.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-3 py-1.5 text-[11px]"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>فتح التقرير / PDF</span>
                    </Link>
                    <Link
                      href={`/matches/${match.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 hover:border-emerald-500/40 text-slate-300 px-3 py-1.5 text-[11px] font-bold"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>لوحة التحليل والمساعد</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Credibility rules */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-white">محتوى التقرير المصدَّق</h3>
            <ul className="space-y-2 text-xs text-slate-300">
              <li>اسم المباراة والفريق المختار والفترة الزمنية الأصلية بدقة (MM:SS).</li>
              <li>ملخص ومؤشرات وملاحظات مرتبطة بلقطات وتوقيتات قابلة للتحقق.</li>
              <li>قراءات OCR وحالات عدم اليقين وسجل اللاعبين كما يراه المدرب.</li>
              <li>التوصيات تُشتق من نقاط الانتباه في البيانات فقط.</li>
            </ul>
          </section>
          <section className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-5 space-y-3">
            <h3 className="text-sm font-extrabold text-amber-200">ضوابط المصداقية</h3>
            <ul className="space-y-2 text-xs text-slate-300">
              <li>لا يُصدر تقرير بنتائج مصطنعة قبل اكتمال المعالجة البصرية للمقطع.</li>
              <li>إجابات المساعد تستند إلى مخرجات المعالجة فقط مع ذكر الأدلة.</li>
              <li>عند غياب البيانات يصرّح المساعد بذلك بدل التخمين أو الاختلاق.</li>
            </ul>
          </section>
        </div>
      </div>
    );
  });
}
