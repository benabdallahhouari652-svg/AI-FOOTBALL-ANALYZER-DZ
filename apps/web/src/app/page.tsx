import React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  Film,
  HardDrive,
  Layers,
  PlusCircle,
  ShieldAlert,
  Users,
} from "lucide-react";
import { AnalysisTypeBadge, JobStatusBadge } from "@/components/AnalysisBadge";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { getDashboardMetrics, listMatches } from "@/lib/repository";
import { formatBytes, formatTimeMMSS } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  return withAuthenticatedShell(({ user, health }) => {
    const metrics = getDashboardMetrics(user.id);
    const matches = listMatches(user.id).slice(0, 5);

    const statCards = [
      {
        label: "المباريات المرفوعة",
        value: String(metrics.totalMatches),
        sub: metrics.totalMatches === 0 ? "بانتظار رفع أول مباراة" : "مسجلة في قاعدة البيانات",
        icon: Film,
      },
      {
        label: "إجمالي الفترات المحددة",
        value: formatTimeMMSS(metrics.totalAnalyzedWindowSec),
        sub: `${metrics.totalJobs} مهمة تحليل زمنية`,
        icon: Clock,
      },
      {
        label: "اللاعبون المسجلون",
        value: String(metrics.registeredPlayers),
        sub: "قائمة اللاعبين المرتبطة بالمباريات",
        icon: Users,
      },
      {
        label: "مساحة الفيديو المخزنة",
        value: formatBytes(metrics.totalVideosBytes),
        sub: health.storageMode === "supabase" ? "تخزين Supabase" : "تخزين محلي آمن",
        icon: HardDrive,
      },
    ];

    return (
      <div className="space-y-6">
        {/* Welcome Hero */}
        <section className="rounded-2xl border border-emerald-500/25 bg-gradient-to-l from-obsidian-900 via-obsidian-900 to-pitch-900/50 p-6 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
                <span>AI FOOTBALL ANALYZER DZ</span>
                <span>·</span>
                <span>المرحلة الأولى (MVP)</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white">
                مرحباً، {user.fullName}
              </h2>
              <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
                ارفع فيديو المباراة بصيغة MP4 أو MOV أو AVI عبر الرفع المجزأ، حدد الفريقين وألوان
                القمصان، واضبط الدقيقة والثانية بدقة لتجهيز التحليل الفني والتكتيكي.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/matches/new"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold px-5 py-3 text-sm transition-colors"
              >
                <PlusCircle className="h-4 w-4" />
                <span>رفع مباراة جديدة</span>
              </Link>
              <Link
                href="/matches"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-obsidian-950/70 hover:border-emerald-500/50 text-white font-semibold px-4 py-3 text-sm transition-colors"
              >
                <span>استعراض مبارياتي</span>
              </Link>
            </div>
          </div>
        </section>

        {/* Real Database Statistics (Zero Fake Data) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {statCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 flex items-start justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-400">{card.label}</p>
                  <p className="text-2xl font-extrabold text-white tabular-nums">{card.value}</p>
                  <p className="text-xs text-emerald-400/90">{card.sub}</p>
                </div>
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                  <Icon className="h-5 w-5" />
                </div>
              </div>
            );
          })}
        </section>

        {/* Recent Matches + Stage Readiness */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <section className="lg:col-span-2 rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">أحدث المباريات المسجلة</h3>
              <Link href="/matches" className="text-xs font-bold text-emerald-400 hover:underline">
                عرض الكل
              </Link>
            </div>

            {matches.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 bg-obsidian-950/60 p-8 text-center space-y-3">
                <Film className="h-10 w-10 text-slate-500 mx-auto" />
                <p className="text-sm font-bold text-slate-200">
                  لا توجد مباريات مرفوعة في قاعدة البيانات حتى الآن
                </p>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  تلتزم المنصة بعدم عرض أي أرقام أو مباريات وهمية. ابدأ برفع فيديو مباراة حقيقي
                  وتحديد الفريق والفترة الزمنية.
                </p>
                <Link
                  href="/matches/new"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2 text-xs"
                >
                  <PlusCircle className="h-4 w-4" />
                  <span>إضافة أول مباراة</span>
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {matches.map((match) => {
                  const latestJob = match.jobs[0];
                  const targetTeamName =
                    match.selectedTeam === "team_one" ? match.teamOneName : match.teamTwoName;
                  return (
                    <Link
                      key={match.id}
                      href={`/matches/${match.id}`}
                      className="block rounded-xl border border-slate-800 hover:border-emerald-500/40 bg-obsidian-950/70 p-4 transition-all"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-white text-sm">{match.title}</span>
                            <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] font-mono text-emerald-300">
                              {match.videoFormat}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-slate-400 flex-wrap">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-white/40"
                                style={{ backgroundColor: match.teamOneColor }}
                              />
                              {match.teamOneName}
                            </span>
                            <span>ضد</span>
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-white/40"
                                style={{ backgroundColor: match.teamTwoColor }}
                              />
                              {match.teamTwoName}
                            </span>
                            <span>·</span>
                            <span className="text-emerald-400 font-semibold">
                              التحليل: {targetTeamName}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {latestJob && (
                            <>
                              <span className="text-xs font-mono text-slate-300 bg-obsidian-800 px-2.5 py-1 rounded-lg">
                                {formatTimeMMSS(latestJob.startTimeSec)} -{" "}
                                {formatTimeMMSS(latestJob.endTimeSec)}
                              </span>
                              <AnalysisTypeBadge type={latestJob.analysisType} />
                              <JobStatusBadge status={latestJob.status} />
                            </>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Credibility Charter & Pipeline Status */}
          <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-emerald-400" />
              <h3 className="text-base font-extrabold text-white">حالة مراحل المنصة</h3>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-emerald-200">المرحلة 1 و2: البنية والرفع وتتبع اللاعبين</p>
                  <p className="text-slate-300 mt-0.5">
                    مفعّلة: الرفع المجزأ، الشريط الزمني، اكتشاف اللاعبين والكرة بـ YOLO، وتتبع
                    ByteTrack/BoT-SORT مع تصنيف الفريقين ودرجة الثقة.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3 space-y-1.5">
                <p className="font-bold text-slate-200">حالة خدمة Python FastAPI</p>
                <p className="text-slate-400">
                  {health.videoServiceOnline
                    ? "الخدمة متصلة وجاهزة لاستقبال مهام التحقق والتهيئة."
                    : "خدمة FastAPI متوقفة حالياً — يمكن تشغيلها للتحقق من الفيديوهات واستكمال المرحلة 2."}
                </p>
                {health.videoServiceCapabilities && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px]">
                      OpenCV: {health.videoServiceCapabilities.opencvAvailable ? "متوفر" : "المرحلة 2"}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px]">
                      YOLO: {health.videoServiceCapabilities.yoloAvailable ? "متوفر" : "المرحلة 2"}
                    </span>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px]">
                      OCR: {health.videoServiceCapabilities.easyocrAvailable ? "متوفر" : "المرحلة 3"}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-slate-300 leading-relaxed">
                  <p className="font-bold text-amber-200">ميثاق المصداقية</p>
                  <p>
                    لا يتم اختراع إحصاءات أو أحداث أو أرقام قمصان قبل تشغيل معالجة الفيديو الفعلية
                    في المراحل 2–5.
                  </p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  });
}
