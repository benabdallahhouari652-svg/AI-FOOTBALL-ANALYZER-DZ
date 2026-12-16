"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Film, PlusCircle, Search, Trash2 } from "lucide-react";
import { AnalysisTypeBadge, JobStatusBadge } from "./AnalysisBadge";
import { formatBytes, formatTimeMMSS } from "@/lib/time";
import type { MatchWithJobs } from "@/lib/types";

export function MatchListClient({ initialMatches }: { initialMatches: MatchWithJobs[] }) {
  const router = useRouter();
  const [matches, setMatches] = useState<MatchWithJobs[]>(initialMatches);
  const [query, setQuery] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return matches;
    return matches.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.teamOneName.toLowerCase().includes(q) ||
        m.teamTwoName.toLowerCase().includes(q) ||
        m.competition.toLowerCase().includes(q)
    );
  }, [matches, query]);

  async function handleDelete(id: string) {
    if (!confirm("هل أنت متأكد من حذف هذه المباراة وملف الفيديو الخاص بها؟")) {
      return;
    }
    setDeletingId(id);
    try {
      const res = await fetch(`/api/matches/${id}`, { method: "DELETE" });
      if (res.ok) {
        setMatches((prev) => prev.filter((m) => m.id !== id));
        router.refresh();
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-500 absolute top-3 start-3.5" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم المباراة أو الفريق..."
            className="w-full rounded-xl border border-slate-700 bg-obsidian-900 py-2.5 ps-10 pe-4 text-sm text-white focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <Link
          href="/matches/new"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2.5 text-sm"
        >
          <PlusCircle className="h-4 w-4" />
          <span>رفع مباراة جديدة</span>
        </Link>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 bg-obsidian-900/70 p-10 text-center space-y-3">
          <Film className="h-10 w-10 text-slate-500 mx-auto" />
          <p className="text-sm font-bold text-slate-200">
            {matches.length === 0 ? "لا توجد مباريات مرفوعة بعد" : "لا توجد نتائج مطابقة للبحث"}
          </p>
          {matches.length === 0 && (
            <Link
              href="/matches/new"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 text-slate-950 font-bold px-4 py-2 text-xs"
            >
              <span>ابدأ برفع مباراة</span>
            </Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {filtered.map((match) => {
            const latestJob = match.jobs[0];
            const targetTeam =
              match.selectedTeam === "team_one" ? match.teamOneName : match.teamTwoName;
            return (
              <div
                key={match.id}
                className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <Link
                      href={`/matches/${match.id}`}
                      className="text-base font-extrabold text-white hover:text-emerald-400 transition-colors"
                    >
                      {match.title}
                    </Link>
                    <span className="rounded bg-slate-800 px-2 py-0.5 text-xs font-mono text-emerald-300">
                      {match.videoFormat}
                    </span>
                    <span className="text-xs text-slate-400">
                      {formatBytes(match.videoSizeBytes)} · المدة:{" "}
                      {formatTimeMMSS(match.videoDurationSec)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-slate-300 flex-wrap">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded-full border border-white/40"
                        style={{ backgroundColor: match.teamOneColor }}
                      />
                      {match.teamOneName}
                    </span>
                    <span className="text-slate-500">ضد</span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-3 w-3 rounded-full border border-white/40"
                        style={{ backgroundColor: match.teamTwoColor }}
                      />
                      {match.teamTwoName}
                    </span>
                    <span className="text-slate-500">|</span>
                    <span className="text-emerald-400 font-semibold">
                      الفريق المختار: {targetTeam}
                    </span>
                    <span className="text-slate-500">|</span>
                    <span>اللاعبون المسجلون: {match.playersCount}</span>
                  </div>

                  {latestJob && (
                    <div className="flex items-center gap-2 flex-wrap pt-1">
                      <span className="text-xs font-mono text-slate-200 bg-obsidian-950 border border-slate-800 px-2.5 py-1 rounded-lg">
                        الفترة: {formatTimeMMSS(latestJob.startTimeSec)} →{" "}
                        {formatTimeMMSS(latestJob.endTimeSec)}
                      </span>
                      <AnalysisTypeBadge type={latestJob.analysisType} />
                      <JobStatusBadge status={latestJob.status} />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Link
                    href={`/matches/${match.id}`}
                    className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-4 py-2 text-xs transition-colors"
                  >
                    فتح وإدارة التحليل
                  </Link>
                  <button
                    type="button"
                    disabled={deletingId === match.id}
                    onClick={() => handleDelete(match.id)}
                    className="rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 p-2 transition-colors disabled:opacity-50"
                    title="حذف المباراة"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
