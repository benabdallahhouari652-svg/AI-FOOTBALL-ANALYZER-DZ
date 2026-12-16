import React from "react";
import Link from "next/link";
import { Users } from "lucide-react";
import { AnalysisSectionView } from "@/components/AnalysisSectionView";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { listMatches, listPlayers } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function PlayerAnalysisPage() {
  return withAuthenticatedShell(({ user }) => {
    const matches = listMatches(user.id);
    const players = listPlayers(user.id);
    const matchMap = new Map(matches.map((m) => [m.id, m]));

    const rosterPanel = (
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-400" />
            <h3 className="text-base font-extrabold text-white">
              سجل اللاعبين المرتبطين بالمباريات ({players.length})
            </h3>
          </div>
          <span className="text-xs text-slate-400">
            لإضافة أو تعديل لاعب، افتح صفحة المباراة من «مبارياتي»
          </span>
        </div>

        {players.length === 0 ? (
          <p className="text-xs text-slate-400 py-4">
            لم يتم تسجيل أي لاعبين يدوياً بعد. أضف اللاعبين من داخل صفحة تفاصيل كل مباراة.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {players.map((p) => {
              const m = matchMap.get(p.matchId);
              const teamLabel = m
                ? p.teamSide === "team_one"
                  ? m.teamOneName
                  : m.teamTwoName
                : p.teamSide;
              return (
                <Link
                  key={p.id}
                  href={`/matches/${p.matchId}`}
                  className="rounded-xl border border-slate-800 hover:border-emerald-500/40 bg-obsidian-950/70 p-3.5 flex items-center gap-3"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 font-mono font-extrabold text-emerald-300 text-sm">
                    {p.jerseyNumber !== null ? p.jerseyNumber : "?"}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{p.playerName}</p>
                    <p className="text-xs text-slate-400 truncate">
                      {teamLabel} · {p.position}
                    </p>
                    {m && (
                      <p className="text-[11px] text-emerald-400/80 truncate">{m.title}</p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    );

    return (
      <AnalysisSectionView
        title="تحليل اللاعبين والتعرف عليهم"
        subtitle="تتبع الأداء الفردي، التمركز، التحركات، القرارات، مع نظام هجين يجمع بين الاكتشاف الآلي (ByteTrack + OCR) والتصحيح اليدوي من المدرب."
        stageDeliveredIn="المرحلة 1 (سجل المدرب) · المراحل 2–4 (التتبع وOCR والتحليل الفردي)"
        filterTypes={["individual", "comprehensive"]}
        matches={matches}
        extraTopSlot={rosterPanel}
        plannedMetrics={[
          "تتبع اللاعبين بين الإطارات بـ ByteTrack أو BoT-SORT مع معرف تتبع ثابت قدر الإمكان.",
          "قراءة رقم القميص بـ OCR مع إظهار درجة الثقة وتسجيل الحالات غير المؤكدة.",
          "تحليل الأداء الفردي: التمركز، التحركات، القرارات، المساهمات، نقاط القوة والضعف.",
        ]}
        credibilityRules={[
          "لا يفترض النظام أن رقم القميص المقروء آلياً صحيح دائماً — التصحيح اليدوي متاح دائماً.",
          "لا يتم اختراع أسماء لاعبين غير مسجلين من المدرب أو غير موثقين.",
          "عدم الادعاء بقياس سرعة (كم/س) أو مسافة (متر) بدون معايرة هندسية للملعب والكاميرا.",
        ]}
      />
    );
  });
}
