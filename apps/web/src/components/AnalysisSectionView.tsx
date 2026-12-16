import React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock, PlusCircle } from "lucide-react";
import { AnalysisTypeBadge, JobStatusBadge } from "./AnalysisBadge";
import { formatTimeMMSS } from "@/lib/time";
import type { AnalysisType, MatchWithJobs } from "@/lib/types";

interface AnalysisSectionViewProps {
  title: string;
  subtitle: string;
  stageDeliveredIn: string;
  filterTypes?: AnalysisType[];
  matches: MatchWithJobs[];
  plannedMetrics: string[];
  credibilityRules: string[];
  extraTopSlot?: React.ReactNode;
}

export function AnalysisSectionView({
  title,
  subtitle,
  stageDeliveredIn,
  filterTypes,
  matches,
  plannedMetrics,
  credibilityRules,
  extraTopSlot,
}: AnalysisSectionViewProps) {
  const matchingEntries = matches.flatMap((match) =>
    match.jobs
      .filter((job) => !filterTypes || filterTypes.includes(job.analysisType))
      .map((job) => ({ match, job }))
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-2xl border border-emerald-500/20 bg-obsidian-900/90 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-0.5 text-xs font-bold text-emerald-300">
            {stageDeliveredIn}
          </span>
          <h2 className="text-xl font-extrabold text-white">{title}</h2>
          <p className="text-sm text-slate-300 max-w-2xl">{subtitle}</p>
        </div>
        <Link
          href="/matches/new"
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2.5 text-xs sm:text-sm shrink-0"
        >
          <PlusCircle className="h-4 w-4" />
          <span>تجهيز تحليل جديد</span>
        </Link>
      </section>

      {extraTopSlot}

      {/* Real Queued / Stored Jobs Matching This Section */}
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-white">
            نطاقات التحليل المسجلة في هذا القسم ({matchingEntries.length})
          </h3>
        </div>

        {matchingEntries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-700 bg-obsidian-950/60 p-8 text-center space-y-2">
            <Clock className="h-8 w-8 text-slate-500 mx-auto" />
            <p className="text-sm font-bold text-slate-200">
              لا توجد مهام تحليل مسجلة ضمن هذا القسم حالياً
            </p>
            <p className="text-xs text-slate-400">
              يمكنك رفع مباراة واختيار هذا النوع من التحليل وتحديد الدقيقة والثانية للبدء.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {matchingEntries.map(({ match, job }) => {
              const teamName =
                job.selectedTeam === "team_one" ? match.teamOneName : match.teamTwoName;
              return (
                <Link
                  key={job.id}
                  href={`/matches/${match.id}`}
                  className="block rounded-xl border border-slate-800 hover:border-emerald-500/40 bg-obsidian-950/70 p-4 transition-all"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-extrabold text-white">{match.title}</p>
                      <p className="text-xs text-slate-400">
                        الفريق المختار:{" "}
                        <span className="text-emerald-400 font-semibold">{teamName}</span>
                        {job.targetScope === "single_player" && job.targetPlayerLabel
                          ? ` · اللاعب: ${job.targetPlayerLabel}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs bg-obsidian-800 px-2.5 py-1 rounded-lg text-emerald-300">
                        {formatTimeMMSS(job.startTimeSec)} → {formatTimeMMSS(job.endTimeSec)}
                      </span>
                      <AnalysisTypeBadge type={job.analysisType} />
                      <JobStatusBadge status={job.status} />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Metrics & Credibility Rules */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-white flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>المؤشرات المعتمدة عند تشغيل المعالجة البصرية</span>
          </h3>
          <ul className="space-y-2 text-xs text-slate-300">
            {plannedMetrics.map((m) => (
              <li key={m} className="flex items-start gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 mt-1.5 shrink-0" />
                <span>{m}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-amber-200 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-amber-400" />
            <span>ضوابط المصداقية وعدم الاختراع</span>
          </h3>
          <ul className="space-y-2 text-xs text-slate-300">
            {credibilityRules.map((r) => (
              <li key={r} className="flex items-start gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
