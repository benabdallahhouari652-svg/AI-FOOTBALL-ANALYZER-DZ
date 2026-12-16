"use client";

// Stage 6: 2D tactical pitch (SVG) + heatmap layer, synced to the playhead.
// Honest-by-construction: positions are normalized camera-frame projections.

import { useMemo } from "react";
import type {
  HeatmapGrid,
  PressureCell,
  TacticalLayout,
  TransitionEvent,
  VisualFrame,
} from "@/lib/visual-engine";

export interface TacticalPitchProps {
  teamOneColor: string;
  teamTwoColor: string;
  teamOneName: string;
  teamTwoName: string;
  layout: TacticalLayout | null;
  heat: HeatmapGrid | null;
  /** Current playhead frame (positions shown as hollow markers). */
  playhead: VisualFrame | null;
  trails: Map<number, Array<{ t: number; x: number; y: number }>>;
  transitions: TransitionEvent[];
  pressure: PressureCell[];
  heatMode: boolean;
  window: { start: number; end: number };
  onWindowChange: (w: { start: number; end: number }) => void;
  sampleTotal: number;
}

const PITCH_W = 105;
const PITCH_H = 68;

function toPitch(x: number, y: number): { px: number; py: number } {
  // normalized camera frame [0-1] → pitch coordinates (margins included)
  return { px: 4 + x * (PITCH_W - 8), py: 4 + y * (PITCH_H - 8) };
}

export default function TacticalPitch(props: TacticalPitchProps) {
  const {
    teamOneColor,
    teamTwoColor,
    teamOneName,
    teamTwoName,
    layout,
    heat,
    playhead,
    trails,
    transitions,
    pressure,
    heatMode,
    window: win,
    onWindowChange,
    sampleTotal,
  } = props;

  const heatMax = heat && heat.maxCount > 0 ? heat.maxCount : 1;

  const trailPaths = useMemo(() => {
    const out: Array<{ trackId: number; d: string; color: string }> = [];
    for (const [trackId, pts] of trails) {
      if (pts.length < 2) continue;
      const d = pts
        .map((p, i) => {
          const { px, py } = toPitch(p.x, p.y);
          return `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`;
        })
        .join(" ");
      const team = playhead?.entities.find((e) => e.trackId === trackId)?.teamSide;
      const color =
        team === "team_one" ? teamOneColor : team === "team_two" ? teamTwoColor : "#94a3b8";
      out.push({ trackId, d, color });
    }
    return out;
  }, [trails, playhead, teamOneColor, teamTwoColor]);

  const renderLineMembers = (
    members: Array<{ trackId: number; x: number; y: number; jersey: number | null }>,
    color: string
  ) =>
    members.map((m) => {
      const { px, py } = toPitch(m.x, m.y);
      return (
        <g key={`line-${m.trackId}`}>
          <circle cx={px} cy={py} r={3.4} fill={color} stroke="#0f172a" strokeWidth={1.2} />
          <text
            x={px}
            y={py - 6}
            fontSize={6}
            fontWeight={800}
            fill="#f8fafc"
            textAnchor="middle"
            paintOrder="stroke"
            stroke="#0f172a"
            strokeWidth={2}
          >
            {m.jersey !== null ? `#${m.jersey}` : `T${m.trackId}`}
          </text>
        </g>
      );
    });

  return (
    <div className="space-y-3">
      {/* Time window selector (affects heat + tactical averages) */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-obsidian-950/70 px-4 py-2.5 text-xs">
        <span className="font-bold text-slate-300">نافذة الزمن:</span>
        <span className="font-mono text-emerald-300">
          {win.start.toFixed(1)}s → {win.end.toFixed(1)}s
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(0.5, win.end - 0.5)}
          step={0.5}
          value={win.start}
          onChange={(e) =>
            onWindowChange({ start: Math.min(Number(e.target.value), win.end - 0.5), end: win.end })
          }
          className="flex-1 min-w-[120px]"
        />
        <input
          type="range"
          min={win.start + 0.5}
          max={Math.max(1, (layout && heat ? Math.max(win.end, 1) : win.end) + 5)}
          step={0.5}
          value={win.end}
          onChange={(e) =>
            onWindowChange({ start: win.start, end: Math.max(Number(e.target.value), win.start + 0.5) })
          }
          className="flex-1 min-w-[120px]"
        />
        <span className="text-slate-500">
          {heatMode ? `النقاط المرصودة: ${sampleTotal}` : "الخط المتقطع = تقدير"}
        </span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0b3d1e]">
        <svg
          viewBox={`-2 -2 ${PITCH_W + 4} ${PITCH_H + 4}`}
          className="w-full min-w-[560px] h-auto"
          role="img"
          aria-label="الخريطة التكتيكية"
        >
          {/* Pitch markings */}
          <rect x={0} y={0} width={PITCH_W} height={PITCH_H} fill="#0e4a26" />
          <g stroke="rgba(255,255,255,0.75)" strokeWidth={0.6} fill="none">
            <rect x={2} y={2} width={PITCH_W - 4} height={PITCH_H - 4} />
            <line x1={PITCH_W / 2} y1={2} x2={PITCH_W / 2} y2={PITCH_H - 2} />
            <circle cx={PITCH_W / 2} cy={PITCH_H / 2} r={9.15} />
            <rect x={2} y={PITCH_H / 2 - 20} width={16.5} height={40} />
            <rect x={PITCH_W - 18.5} y={PITCH_H / 2 - 20} width={16.5} height={40} />
            <rect x={2} y={PITCH_H / 2 - 9} width={5.5} height={18} />
            <rect x={PITCH_W - 7.5} y={PITCH_H / 2 - 9} width={5.5} height={18} />
          </g>

          {/* Heatmap layer */}
          {heatMode && heat
            ? heat.cells.map((c) => {
                const w = (PITCH_W - 8) / heat.cols;
                const h = (PITCH_H - 8) / heat.rows;
                const px = 4 + c.gx * w;
                const py = 4 + c.gy * h;
                const intensity = c.count / heatMax;
                return (
                  <rect
                    key={`heat-${c.gx}-${c.gy}`}
                    x={px}
                    y={py}
                    width={w}
                    height={h}
                    fill={`rgba(245,158,11,${(0.15 + 0.75 * intensity).toFixed(2)})`}
                    stroke="rgba(0,0,0,0.25)"
                    strokeWidth={0.3}
                  >
                    <title>{`${c.count} موضعاً مرصوداً`}</title>
                  </rect>
                );
              })
            : null}

          {/* Pressure cells (observed opponents near ball) */}
          {!heatMode && pressure.length
            ? pressure.map((c) => {
                const w = (PITCH_W - 8) / 12;
                const h = (PITCH_H - 8) / 7;
                return (
                  <rect
                    key={`press-${c.gx}-${c.gy}`}
                    x={4 + c.gx * w}
                    y={4 + c.gy * h}
                    width={w}
                    height={h}
                    fill={`rgba(239,68,68,${Math.min(0.45, 0.12 + c.count * 0.06).toFixed(2)})`}
                    stroke="rgba(239,68,68,0.55)"
                    strokeWidth={0.4}
                    strokeDasharray="2 1.4"
                  >
                    <title>{`منطقة ضغط مرصودة (${c.count})`}</title>
                  </rect>
                );
              })
            : null}

          {/* Tactical depth lines (only when sufficient data) */}
          {!heatMode && layout ? (
            <g>
              {layout.teamOne.available
                ? layout.teamOne.lines.map((line) => {
                    const pts = line.members.map((m) => toPitch(m.x, m.y));
                    const avgY = pts.reduce((s, p) => s + p.py, 0) / pts.length;
                    return (
                      <g key={`t1-${line.label}`}>
                        <line
                          x1={6}
                          y1={avgY}
                          x2={PITCH_W - 6}
                          y2={avgY}
                          stroke={teamOneColor}
                          strokeWidth={1}
                          strokeDasharray="5 3.5"
                          opacity={0.9}
                        />
                        <text x={8} y={avgY - 2.4} fontSize={4.6} fontWeight={700} fill={teamOneColor}>
                          {line.label} · {teamOneName}
                          {line.maxGap > 0.25 ? ` · فجوة ${line.maxGap.toFixed(2)}` : ""}
                        </text>
                        {renderLineMembers(line.members, teamOneColor)}
                      </g>
                    );
                  })
                : null}
              {layout.teamTwo.available
                ? layout.teamTwo.lines.map((line) => {
                    const pts = line.members.map((m) => toPitch(m.x, m.y));
                    const avgY = pts.reduce((s, p) => s + p.py, 0) / pts.length;
                    return (
                      <g key={`t2-${line.label}`}>
                        <line
                          x1={6}
                          y1={avgY}
                          x2={PITCH_W - 6}
                          y2={avgY}
                          stroke={teamTwoColor}
                          strokeWidth={1}
                          strokeDasharray="5 3.5"
                          opacity={0.9}
                        />
                        <text
                          x={PITCH_W - 8}
                          y={avgY - 2.4}
                          fontSize={4.6}
                          fontWeight={700}
                          fill={teamTwoColor}
                          textAnchor="end"
                        >
                          {line.label} · {teamTwoName}
                        </text>
                        {renderLineMembers(line.members, teamTwoColor)}
                      </g>
                    );
                  })
                : null}
              {!layout.teamOne.available && !layout.teamTwo.available ? (
                <text
                  x={PITCH_W / 2}
                  y={PITCH_H / 2}
                  fontSize={5.4}
                  fontWeight={700}
                  fill="#fde68a"
                  textAnchor="middle"
                >
                  {layout.teamOne.reason}
                </text>
              ) : null}
            </g>
          ) : null}

          {/* Trails (observed points) */}
          {!heatMode
            ? trailPaths.map((t) => (
                <path
                  key={`trail-${t.trackId}`}
                  d={t.d}
                  fill="none"
                  stroke={t.color}
                  strokeWidth={1.1}
                  opacity={0.65}
                  strokeDasharray="3 2.6"
                />
              ))
            : null}

          {/* Playhead entities (current video time) */}
          {playhead
            ? playhead.entities.map((e) => {
                const { px, py } = toPitch(e.center.x, e.center.y);
                const color =
                  e.teamSide === "team_one"
                    ? teamOneColor
                    : e.teamSide === "team_two"
                      ? teamTwoColor
                      : "#94a3b8";
                return (
                  <g key={`ph-${e.trackId}`}>
                    <circle
                      cx={px}
                      cy={py}
                      r={3.8}
                      fill={color}
                      fillOpacity={0.35}
                      stroke={color}
                      strokeWidth={1.4}
                    />
                    <text
                      x={px}
                      y={py + 1.6}
                      fontSize={5}
                      fontWeight={800}
                      fill="#fff"
                      textAnchor="middle"
                      paintOrder="stroke"
                      stroke="#0f172a"
                      strokeWidth={1.8}
                    >
                      {e.jersey !== null ? `${e.jersey}` : `${e.trackId}`}
                    </text>
                  </g>
                );
              })
            : null}
          {playhead?.ball ? (
            <circle
              cx={toPitch(playhead.ball.center.x, playhead.ball.center.y).px}
              cy={toPitch(playhead.ball.center.x, playhead.ball.center.y).py}
              r={2.4}
              fill="#facc15"
              stroke="#0f172a"
              strokeWidth={1}
            />
          ) : null}

          {/* Transition markers (observed possession changes) */}
          {!heatMode
            ? transitions
                .filter((tr) => tr.t >= win.start && tr.t <= win.end)
                .map((tr, i) => {
                  const snap = playhead; // marker uses ball pos of playhead only when near
                  if (!snap?.ball) return null;
                  const { px, py } = toPitch(snap.ball.center.x, snap.ball.center.y);
                  return (
                    <g key={`tr-${i}`} opacity={0.95}>
                      <circle cx={px} cy={py} r={5.4} fill="none" stroke="#f472b6" strokeWidth={1.2} />
                      <text x={px} y={py - 7} fontSize={4.4} fontWeight={800} fill="#f472b6" textAnchor="middle">
                        {`انتقال ${tr.t.toFixed(1)}s`}
                      </text>
                    </g>
                  );
                })
            : null}
        </svg>
      </div>

      <p className="text-[11px] leading-5 text-slate-500">
        {layout?.note ??
          "المواقع إسقاطات معيارية داخل إطار الكاميرا؛ لا تُدّعى سرعات أو مسافات حقيقية بدون معايرة الملعب."}{" "}
        {heatMode
          ? "الحرارة تُبنى حصراً من نقاط العينة المرصودة داخل النافذة الزمنية المحددة."
          : ""}
      </p>
    </div>
  );
}
