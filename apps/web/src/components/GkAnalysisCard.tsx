"use client";

// Stage 6: goalkeeper graphical analysis — position, ball, shot directions,
// movement path and ESTIMATED coverage. Honest empty state when no GK exists.

import type { GkAnalysis } from "@/lib/visual-engine";

export interface GkAnalysisCardProps {
  analysis: GkAnalysis;
  teamOneColor: string;
  teamTwoColor: string;
}

const W = 100;
const H = 62;

function px(x: number): number {
  return 4 + x * (W - 8);
}
function py(y: number): number {
  return 4 + y * (H - 8);
}

export default function GkAnalysisCard({ analysis, teamOneColor, teamTwoColor }: GkAnalysisCardProps) {
  if (!analysis.available) {
    return (
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
        {analysis.reason}
      </div>
    );
  }

  const gkColor = analysis.teamSide === "team_one" ? teamOneColor : teamTwoColor;
  const pathD = analysis.path
    .map((p, i) => `${i === 0 ? "M" : "L"}${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`)
    .join(" ");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="font-bold text-white">
          الحارس: {analysis.playerName || "مسجّل بدون اسم"}
        </span>
        <span className="rounded-lg border border-slate-700 bg-obsidian-950 px-2 py-0.5 font-mono text-slate-300">
          {analysis.path.length} موقع مرصود
        </span>
        <span className="rounded-lg border border-slate-700 bg-obsidian-950 px-2 py-0.5 font-mono text-yellow-300">
          {analysis.shotArrows.length} اتجاه كرة مرصود
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#08130d]">
        <svg viewBox={`-2 -2 ${W + 4} ${H + 4}`} className="w-full min-w-[480px] h-auto" role="img" aria-label="تحليل حارس المرمى">
          <rect x={0} y={0} width={W} height={H} fill="#0b2e1a" />
          <g stroke="rgba(255,255,255,0.7)" strokeWidth={0.5} fill="none">
            <rect x={2} y={2} width={W - 4} height={H - 4} />
            {/* goal (right side, illustrative camera-side goal) */}
            <rect x={W - 4} y={H / 2 - 9} width={3} height={18} strokeWidth={1.1} />
            <rect x={W - 26} y={H / 2 - 14} width={22} height={28} />
          </g>

          {/* Estimated coverage (explicitly dashed = estimate) */}
          {analysis.coverage ? (
            <ellipse
              cx={px(analysis.coverage.x)}
              cy={py(analysis.coverage.y)}
              rx={analysis.coverage.rx * (W - 8)}
              ry={analysis.coverage.ry * (H - 8)}
              fill={gkColor}
              fillOpacity={0.12}
              stroke={gkColor}
              strokeWidth={0.7}
              strokeDasharray="3 2"
            />
          ) : null}

          {/* GK movement path (observed) */}
          {pathD ? (
            <path d={pathD} fill="none" stroke={gkColor} strokeWidth={1.2} strokeDasharray="4 2.4" opacity={0.95} />
          ) : null}
          {analysis.path.map((p, i) => (
            <circle key={`gp-${i}`} cx={px(p.x)} cy={py(p.y)} r={1.1} fill={gkColor} />
          ))}

          {/* Ball observations */}
          {analysis.ballPoints.map((b, i) => (
            <circle key={`bp-${i}`} cx={px(b.x)} cy={py(b.y)} r={1.5} fill="#facc15" stroke="#0f172a" strokeWidth={0.4} />
          ))}

          {/* Shot / ball-direction arrows (observed movement, dashed = derived) */}
          {analysis.shotArrows.map((s, i) => {
            const x1 = px(s.from.x);
            const y1 = py(s.from.y);
            const x2 = px(s.to.x);
            const y2 = py(s.to.y);
            const angle = Math.atan2(y2 - y1, x2 - x1);
            const a1 = angle - 0.4;
            const a2 = angle + 0.4;
            return (
              <g key={`shot-${i}`} stroke="#f472b6" strokeWidth={0.9} strokeDasharray="2.6 1.8" fill="none">
                <line x1={x1} y1={y1} x2={x2} y2={y2} />
                <line x1={x2} y1={y2} x2={x2 - 3 * Math.cos(a1)} y2={y2 - 3 * Math.sin(a1)} />
                <line x1={x2} y1={y2} x2={x2 - 3 * Math.cos(a2)} y2={y2 - 3 * Math.sin(a2)} />
              </g>
            );
          })}

          {/* GK marker at latest observed position */}
          {analysis.currentPosition ? (
            <g>
              <circle
                cx={px(analysis.currentPosition.x)}
                cy={py(analysis.currentPosition.y)}
                r={3.2}
                fill={gkColor}
                stroke="#0f172a"
                strokeWidth={1}
              />
              <text
                x={px(analysis.currentPosition.x)}
                y={py(analysis.currentPosition.y) + 1.4}
                fontSize={4.4}
                fontWeight={800}
                fill="#fff"
                textAnchor="middle"
              >
                GK
              </text>
            </g>
          ) : null}

          <text x={6} y={9} fontSize={4.6} fontWeight={700} fill="#e2e8f0">
            تحليل حارس المرمى (مرصود + تقديري بوضوح)
          </text>
        </svg>
      </div>

      <ul className="space-y-1 text-[11px] leading-5 text-slate-500">
        {analysis.notes.map((n, i) => (
          <li key={i}>• {n}</li>
        ))}
      </ul>
    </div>
  );
}
