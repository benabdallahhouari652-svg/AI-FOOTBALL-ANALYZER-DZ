// ============================================================================
// Stage 6: Visual Analysis Engine — annotation timeline, tactical layout,
// heatmaps, pressure zones, pass candidates and goalkeeper analysis.
//
// Credibility contract (README rules enforced here):
//  * Every drawn element derives from OBSERVED sampled frames (frameSnapshots
//    / samplePoints / ballPoints). Nothing is invented.
//  * "Observed" vs "estimated" is explicit: exact sample times are observed;
//    anything between two samples is linearly interpolated and flagged.
//  * No speed or distance in meters/km/h — only normalized camera units [0-1].
//  * Pass candidates require sufficient evidence (two nearby ball sightings
//    with a clear nearest-player change); otherwise nothing is drawn.
//  * Tactical lines require ≥3 classified players per team, otherwise an
//    honest "insufficient data" reason is returned instead of fake lines.
// ============================================================================

import type {
  BallPoint,
  FrameSnapshot,
  PlayerRecord,
  TrackingPoint,
  TrackingResultRecord,
  TrackingTrackRecord,
} from "./types";

export type VisualMode = "original" | "annotated" | "tactical" | "heatmap";

export interface BBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface ResolvedEntity {
  trackId: number;
  bbox: BBox;
  center: { x: number; y: number };
  teamSide: "team_one" | "team_two" | "uncertain";
  teamConfidence: number;
  jersey: number | null;
  jerseySource: "linked" | "ocr" | null;
  jerseyConfidence: number;
  kitConfidence: number;
  playerName: string | null;
}

export interface VisualBall {
  bbox: BBox;
  center: { x: number; y: number };
  confidence: number;
}

export interface VisualFrame {
  t: number;
  entities: ResolvedEntity[];
  ball: VisualBall | null;
  /** true = exactly on a sampled frame (observed); false = interpolated. */
  observed: boolean;
}

export interface TrailPoint {
  t: number;
  x: number;
  y: number;
}

export interface DirectionArrow {
  trackId: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export interface PassCandidate {
  t1: number;
  t2: number;
  fromTrackId: number;
  toTrackId: number;
  fromTeam: "team_one" | "team_two" | "uncertain";
  toTeam: "team_one" | "team_two" | "uncertain";
  fromPos: { x: number; y: number };
  toPos: { x: number; y: number };
  movedDist: number;
  confidence: number;
}

export interface TransitionEvent {
  t: number;
  fromTeam: "team_one" | "team_two";
  toTeam: "team_one" | "team_two";
  fromTrackId: number;
  toTrackId: number;
}

export interface PressureCell {
  gx: number;
  gy: number;
  count: number;
}

export interface HeatmapGrid {
  cols: number;
  rows: number;
  cells: Array<{ gx: number; gy: number; count: number }>;
  maxCount: number;
  totalPoints: number;
}

export interface TeamTacticalLine {
  label: string;
  members: Array<{ trackId: number; x: number; y: number; jersey: number | null }>;
  /** Max horizontal gap inside the line (camera units) — spaces indicator. */
  maxGap: number;
}

export interface TeamTacticalLayout {
  teamSide: "team_one" | "team_two";
  available: boolean;
  reason?: string;
  playerCount: number;
  lines: TeamTacticalLine[];
}

export interface TacticalLayout {
  teamOne: TeamTacticalLayout;
  teamTwo: TeamTacticalLayout;
  pressure: PressureCell[];
  transitions: TransitionEvent[];
  note: string;
}

export interface PassAnalysis {
  candidates: PassCandidate[];
  note: string;
}

export interface GkShotArrow {
  t: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export interface GkAnalysis {
  available: boolean;
  reason?: string;
  playerName?: string;
  teamSide?: "team_one" | "team_two";
  path: TrailPoint[];
  currentPosition?: { x: number; y: number };
  ballPoints: BallPoint[];
  shotArrows: GkShotArrow[];
  coverage?: { x: number; y: number; rx: number; ry: number };
  notes: string[];
}

// ---------------------------------------------------------------------------
// Track index: resolve jersey (linked > OCR-read) and team metadata
// ---------------------------------------------------------------------------

export interface TrackMeta {
  trackId: number;
  teamSide: "team_one" | "team_two" | "uncertain";
  teamConfidence: number;
  avgJerseyHex: string;
  jersey: number | null;
  jerseySource: "linked" | "ocr" | null;
  jerseyConfidence: number;
  playerName: string | null;
  samplePoints: TrackingPoint[];
}

export function buildTrackIndex(
  tracking: TrackingResultRecord,
  players: PlayerRecord[]
): Map<number, TrackMeta> {
  const index = new Map<number, TrackMeta>();
  for (const t of tracking.tracks) {
    index.set(t.trackId, {
      trackId: t.trackId,
      teamSide: t.teamSide,
      teamConfidence: t.teamConfidence,
      avgJerseyHex: t.avgJerseyHex,
      jersey: null,
      jerseySource: null,
      jerseyConfidence: 0,
      playerName: null,
      samplePoints: t.samplePoints || [],
    });
  }
  // Coach-linked players override OCR (verified roster beats machine read).
  for (const p of players) {
    for (const tid of p.trackerIds || []) {
      const meta = index.get(tid);
      if (!meta) continue;
      meta.playerName = p.playerName;
      if (p.jerseyNumber !== null && p.jerseyNumber !== undefined) {
        meta.jersey = p.jerseyNumber;
        meta.jerseySource = "linked";
        meta.jerseyConfidence = p.verifiedByCoach ? 1 : meta.jerseyConfidence || 0.5;
      }
    }
  }
  // OCR reads fill gaps only (never overwrite a linked number).
  for (const t of tracking.tracks) {
    const meta = index.get(t.trackId);
    if (!meta || meta.jersey !== null) continue;
    const ocr = t.jerseyOcr;
    if (ocr && ocr.state === "read" && ocr.number !== null) {
      meta.jersey = ocr.number;
      meta.jerseySource = "ocr";
      meta.jerseyConfidence = ocr.confidence;
    }
  }
  return index;
}

// ---------------------------------------------------------------------------
// Annotation timeline + interpolation
// ---------------------------------------------------------------------------

export interface AnnotationTimeline {
  snapshots: VisualFrame[];
  minT: number;
  maxT: number;
  sampleInterval: number;
  hasData: boolean;
}

export function buildAnnotationTimeline(
  tracking: TrackingResultRecord,
  index: Map<number, TrackMeta>
): AnnotationTimeline {
  const raw: FrameSnapshot[] = tracking.frameSnapshots || [];
  const snapshots: VisualFrame[] = raw.map((s) => {
    const entities: ResolvedEntity[] = (s.p || []).map((row) => {
      const [trackId, x1, y1, x2, y2, kitConf] = row;
      const meta = index.get(trackId);
      return {
        trackId,
        bbox: { x1, y1, x2, y2 },
        center: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
        teamSide: meta?.teamSide ?? "uncertain",
        teamConfidence: meta?.teamConfidence ?? 0,
        jersey: meta?.jersey ?? null,
        jerseySource: meta?.jerseySource ?? null,
        jerseyConfidence: meta?.jerseyConfidence ?? 0,
        kitConfidence: kitConf,
        playerName: meta?.playerName ?? null,
      };
    });
    let ball: VisualBall | null = null;
    if (s.b) {
      const [x1, y1, x2, y2, conf] = s.b;
      ball = {
        bbox: { x1, y1, x2, y2 },
        center: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 },
        confidence: conf,
      };
    }
    return { t: s.t, entities, ball, observed: true };
  });
  snapshots.sort((a, b) => a.t - b.t);
  const minT = snapshots.length ? snapshots[0].t : 0;
  const maxT = snapshots.length ? snapshots[snapshots.length - 1].t : 0;
  const sampleInterval =
    snapshots.length > 1 ? Math.max(0.05, (maxT - minT) / (snapshots.length - 1)) : 0.5;
  return { snapshots, minT, maxT, sampleInterval, hasData: snapshots.length > 0 };
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/** Nearest-snapshot lookup with linear interpolation between samples. */
export function sampleVisualFrame(timeline: AnnotationTimeline, t: number): VisualFrame {
  const { snapshots } = timeline;
  if (!snapshots.length) return { t, entities: [], ball: null, observed: false };
  // Exact/near hit (within 80ms) → observed frame.
  let lo = 0;
  let hi = snapshots.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (snapshots[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  const after = snapshots[lo];
  const before = snapshots[lo - 1] ?? after;
  if (Math.abs(after.t - t) <= 0.08) return after;
  if (!before || Math.abs(t - before.t) <= 0.08) return before;
  if (t < snapshots[0].t) return { ...snapshots[0], observed: false };
  if (t > snapshots[snapshots.length - 1].t) {
    return { ...snapshots[snapshots.length - 1], observed: false };
  }
  const span = after.t - before.t;
  const k = span > 0 ? (t - before.t) / span : 0;
  const byId = new Map(before.entities.map((e) => [e.trackId, e]));
  const entities: ResolvedEntity[] = after.entities.map((e) => {
    const b = byId.get(e.trackId);
    if (!b) return { ...e };
    return {
      ...e,
      bbox: {
        x1: lerp(b.bbox.x1, e.bbox.x1, k),
        y1: lerp(b.bbox.y1, e.bbox.y1, k),
        x2: lerp(b.bbox.x2, e.bbox.x2, k),
        y2: lerp(b.bbox.y2, e.bbox.y2, k),
      },
      center: { x: lerp(b.center.x, e.center.x, k), y: lerp(b.center.y, e.center.y, k) },
      kitConfidence: lerp(b.kitConfidence, e.kitConfidence, k),
    };
  });
  let ball: VisualBall | null = null;
  if (after.ball && before.ball) {
    ball = {
      bbox: {
        x1: lerp(before.ball.bbox.x1, after.ball.bbox.x1, k),
        y1: lerp(before.ball.bbox.y1, after.ball.bbox.y1, k),
        x2: lerp(before.ball.bbox.x2, after.ball.bbox.x2, k),
        y2: lerp(before.ball.bbox.y2, after.ball.bbox.y2, k),
      },
      center: {
        x: lerp(before.ball.center.x, after.ball.center.x, k),
        y: lerp(before.ball.center.y, after.ball.center.y, k),
      },
      confidence: lerp(before.ball.confidence, after.ball.confidence, k),
    };
  } else {
    ball = after.ball ?? before.ball;
  }
  return { t, entities, ball, observed: false };
}

// ---------------------------------------------------------------------------
// Trails + direction arrows (observed sample points only)
// ---------------------------------------------------------------------------

export function buildTrails(
  timeline: AnnotationTimeline,
  t: number,
  windowSec = 2.0
): { trails: Map<number, TrailPoint[]>; arrows: DirectionArrow[] } {
  const trails = new Map<number, TrailPoint[]>();
  const from = t - windowSec;
  for (const s of timeline.snapshots) {
    if (s.t < from || s.t > t) continue;
    for (const e of s.entities) {
      const arr = trails.get(e.trackId) ?? [];
      arr.push({ t: s.t, x: e.center.x, y: e.center.y });
      trails.set(e.trackId, arr);
    }
  }
  const arrows: DirectionArrow[] = [];
  for (const [trackId, pts] of trails) {
    if (pts.length < 2) continue;
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 0.008) continue; // no meaningful movement → no arrow
    arrows.push({ trackId, from: { x: a.x, y: a.y }, to: { x: b.x, y: b.y } });
  }
  return { trails, arrows };
}

// ---------------------------------------------------------------------------
// Pass candidates — evidence-gated (never drawn without proof)
// ---------------------------------------------------------------------------

const PASS_MAX_GAP_SEC = 2.0;
const PASS_MIN_MOVE = 0.045;
const PASS_MAX_PROXIMITY = 0.28;

export function detectPassCandidates(timeline: AnnotationTimeline): PassAnalysis {
  const candidates: PassCandidate[] = [];
  const snaps = timeline.snapshots;
  for (let i = 0; i + 1 < snaps.length; i++) {
    const a = snaps[i];
    const b = snaps[i + 1];
    if (!a.ball || !b.ball) continue;
    const gap = b.t - a.t;
    if (gap <= 0.05 || gap > PASS_MAX_GAP_SEC) continue;
    const moved = Math.hypot(
      b.ball.center.x - a.ball.center.x,
      b.ball.center.y - a.ball.center.y
    );
    if (moved < PASS_MIN_MOVE) continue;
    const fromE = nearestEntity(a.entities, a.ball.center);
    const toE = nearestEntity(b.entities, b.ball.center);
    if (!fromE || !toE) continue;
    if (fromE.entity.trackId === toE.entity.trackId) continue;
    if (fromE.dist > PASS_MAX_PROXIMITY || toE.dist > PASS_MAX_PROXIMITY) continue;
    const avgBallConf = (a.ball.confidence + b.ball.confidence) / 2;
    const moveScore = Math.min(1, moved / 0.12);
    const proxScore = 1 - (fromE.dist + toE.dist) / (2 * PASS_MAX_PROXIMITY);
    const confidence = Math.min(
      0.92,
      Math.round((0.35 + 0.25 * avgBallConf + 0.25 * moveScore + 0.15 * proxScore) * 100) / 100
    );
    candidates.push({
      t1: a.t,
      t2: b.t,
      fromTrackId: fromE.entity.trackId,
      toTrackId: toE.entity.trackId,
      fromTeam: fromE.entity.teamSide,
      toTeam: toE.entity.teamSide,
      fromPos: { ...a.ball.center },
      toPos: { ...b.ball.center },
      movedDist: Math.round(moved * 1000) / 1000,
      confidence,
    });
  }
  return {
    candidates,
    note: candidates.length
      ? "خطوط التمرير مرشحات مستندة إلى حركة الكرة بين لقطتين مرصودتين وقريبَيْها الأقربين — تُرسم بخط متقطع ودرجة ثقة، وليست تمريرات مؤكدة."
      : "لا توجد لقطات كافية لاستنتاج تمريرة (يلزم انتقال واضح للكرة بين لاعبين قريبَيْن في زمن قصير).",
  };
}

function nearestEntity(
  entities: ResolvedEntity[],
  p: { x: number; y: number }
): { entity: ResolvedEntity; dist: number } | null {
  let best: { entity: ResolvedEntity; dist: number } | null = null;
  for (const e of entities) {
    const d = Math.hypot(e.center.x - p.x, e.center.y - p.y);
    if (!best || d < best.dist) best = { entity: e, dist: d };
  }
  return best;
}

// ---------------------------------------------------------------------------
// Ball possession transitions (observed nearest-player team change)
// ---------------------------------------------------------------------------

export function detectTransitions(timeline: AnnotationTimeline): TransitionEvent[] {
  const events: TransitionEvent[] = [];
  let prev: { t: number; team: "team_one" | "team_two"; trackId: number } | null = null;
  for (const s of timeline.snapshots) {
    if (!s.ball) continue;
    const n = nearestEntity(s.entities, s.ball.center);
    if (!n) continue;
    const team = n.entity.teamSide;
    if (team !== "team_one" && team !== "team_two") {
      prev = null;
      continue;
    }
    if (prev && prev.team !== team && s.t - prev.t <= 3.0) {
      events.push({
        t: s.t,
        fromTeam: prev.team,
        toTeam: team,
        fromTrackId: prev.trackId,
        toTrackId: n.entity.trackId,
      });
    }
    prev = { t: s.t, team, trackId: n.entity.trackId };
  }
  return events.slice(0, 40);
}

// ---------------------------------------------------------------------------
// Pressure zones — opponents near the ball (observed, per snapshot)
// ---------------------------------------------------------------------------

const PRESS_RADIUS = 0.16;

export function buildPressureCells(
  timeline: AnnotationTimeline,
  window?: { start: number; end: number }
): PressureCell[] {
  const grid = new Map<string, { gx: number; gy: number; count: number }>();
  const COLS = 12;
  const ROWS = 7;
  for (const s of timeline.snapshots) {
    if (window && (s.t < window.start || s.t > window.end)) continue;
    if (!s.ball) continue;
    const nearest = nearestEntity(s.entities, s.ball.center);
    if (!nearest) continue;
    for (const e of s.entities) {
      if (e.trackId === nearest.entity.trackId) continue;
      if (e.teamSide === nearest.entity.teamSide) continue;
      const d = Math.hypot(e.center.x - s.ball.center.x, e.center.y - s.ball.center.y);
      if (d > PRESS_RADIUS) continue;
      const gx = Math.min(COLS - 1, Math.max(0, Math.floor(e.center.x * COLS)));
      const gy = Math.min(ROWS - 1, Math.max(0, Math.floor(e.center.y * ROWS)));
      const key = `${gx}:${gy}`;
      const cell = grid.get(key) ?? { gx, gy, count: 0 };
      cell.count += 1;
      grid.set(key, cell);
    }
  }
  return [...grid.values()].sort((a, b) => b.count - a.count).slice(0, 24);
}

// ---------------------------------------------------------------------------
// Heatmaps — grid counts from OBSERVED sample points in a time window
// ---------------------------------------------------------------------------

export function buildHeatmap(
  tracking: TrackingResultRecord,
  filter: (t: TrackingTrackRecord) => boolean,
  window: { start: number; end: number },
  cols = 10,
  rows = 6
): HeatmapGrid {
  const cells = new Map<string, { gx: number; gy: number; count: number }>();
  let total = 0;
  for (const t of tracking.tracks) {
    if (!filter(t)) continue;
    for (const p of t.samplePoints || []) {
      if (p.t < window.start || p.t > window.end) continue;
      const gx = Math.min(cols - 1, Math.max(0, Math.floor(p.x * cols)));
      const gy = Math.min(rows - 1, Math.max(0, Math.floor(p.y * rows)));
      const key = `${gx}:${gy}`;
      const cell = cells.get(key) ?? { gx, gy, count: 0 };
      cell.count += 1;
      cells.set(key, cell);
      total += 1;
    }
  }
  const list = [...cells.values()];
  const maxCount = list.reduce((m, c) => Math.max(m, c.count), 0);
  return { cols, rows, cells: list, maxCount, totalPoints: total };
}

// ---------------------------------------------------------------------------
// Tactical 2D layout — depth lines with sufficiency gates
// ---------------------------------------------------------------------------

const MIN_PLAYERS_FOR_LINES = 3;

export function buildTacticalLayout(
  tracking: TrackingResultRecord,
  index: Map<number, TrackMeta>,
  window: { start: number; end: number },
  pressure: PressureCell[],
  transitions: TransitionEvent[]
): TacticalLayout {
  const buildTeam = (teamSide: "team_one" | "team_two"): TeamTacticalLayout => {
    const members: Array<{
      trackId: number;
      x: number;
      y: number;
      jersey: number | null;
      depth: number;
    }> = [];
    for (const t of tracking.tracks) {
      if (t.teamSide !== teamSide) continue;
      const pts = (t.samplePoints || []).filter(
        (p) => p.t >= window.start && p.t <= window.end
      );
      if (!pts.length) continue;
      const x = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      members.push({
        trackId: t.trackId,
        x: Math.round(x * 1000) / 1000,
        y: Math.round(y * 1000) / 1000,
        jersey: index.get(t.trackId)?.jersey ?? null,
        depth: y,
      });
    }
    if (members.length < MIN_PLAYERS_FOR_LINES) {
      return {
        teamSide,
        available: false,
        playerCount: members.length,
        lines: [],
        reason: `يتطلب رسم خطوط الفرقة 3 لاعبين مصنّفين على الأقل داخل النطاق — المتاح ${members.length}. لا تُرسم خطوط وهمية.`,
      };
    }
    // Depth terciles inside the camera frame (NOT claimed tactical roles).
    const sorted = [...members].sort((a, b) => b.depth - a.depth);
    const n = sorted.length;
    const cut1 = Math.ceil(n / 3);
    const cut2 = Math.ceil((2 * n) / 3);
    const groups: Array<{ label: string; members: typeof sorted }> = [
      { label: "خط العمق الأقصى (الأقرب لعمق الكاميرا)", members: sorted.slice(0, cut1) },
      { label: "خط العمق الأوسط", members: sorted.slice(cut1, cut2) },
      { label: "خط العمق الأدنى (الأبعد عن الكاميرا)", members: sorted.slice(cut2) },
    ];
    const lines: TeamTacticalLine[] = groups
      .filter((g) => g.members.length > 0)
      .map((g) => {
        const byX = [...g.members].sort((a, b) => a.x - b.x);
        let maxGap = 0;
        for (let i = 1; i < byX.length; i++) {
          maxGap = Math.max(maxGap, byX[i].x - byX[i - 1].x);
        }
        return {
          label: g.label,
          members: g.members.map((m) => ({
            trackId: m.trackId,
            x: m.x,
            y: m.y,
            jersey: m.jersey,
          })),
          maxGap: Math.round(maxGap * 1000) / 1000,
        };
      });
    return { teamSide, available: true, playerCount: members.length, lines };
  };

  return {
    teamOne: buildTeam("team_one"),
    teamTwo: buildTeam("team_two"),
    pressure,
    transitions,
    note: "المواقع إسقاطات معيارية [0-1] داخل إطار الكاميرا (ليست إحداثيات ملعب حقيقية). خطوط العمق تُحسب بترتيب العمق داخل الإطار ولا تُدّعى تنظيماً تكتيكياً معتمداً.",
  };
}

// ---------------------------------------------------------------------------
// Goalkeeper analysis — only with a registered GK player
// ---------------------------------------------------------------------------

export function buildGkAnalysis(
  tracking: TrackingResultRecord,
  players: PlayerRecord[],
  window: { start: number; end: number }
): GkAnalysis {
  const gk = players.find(
    (p) => typeof p.position === "string" && p.position.includes("حارس")
  );
  if (!gk) {
    return {
      available: false,
      reason:
        "لا يوجد لاعب مسجّل بمركز «حارس المرمى» في سجل المباراة — سجّل الحارس من بطاقة اللاعب ليُبنى التحليل عليه (لا يُخترع حارس من الفيديو).",
      path: [],
      ballPoints: [],
      shotArrows: [],
      notes: [],
    };
  }
  const trackIds = new Set(gk.trackerIds || []);
  const path: TrailPoint[] = [];
  for (const t of tracking.tracks) {
    if (!trackIds.has(t.trackId)) continue;
    for (const p of t.samplePoints || []) {
      if (p.t >= window.start && p.t <= window.end) {
        path.push({ t: p.t, x: p.x, y: p.y });
      }
    }
  }
  path.sort((a, b) => a.t - b.t);
  const ballPoints = (tracking.ballPoints || []).filter(
    (b) => b.t >= window.start && b.t <= window.end
  );
  // Shot direction = observed ball movement segments (no speed claimed).
  const shotArrows: GkShotArrow[] = [];
  for (let i = 0; i + 1 < ballPoints.length; i++) {
    const a = ballPoints[i];
    const b = ballPoints[i + 1];
    const gap = b.t - a.t;
    if (gap <= 0.05 || gap > 1.5) continue;
    const moved = Math.hypot(b.x - a.x, b.y - a.y);
    if (moved < 0.06) continue;
    shotArrows.push({
      t: b.t,
      from: { x: a.x, y: a.y },
      to: { x: b.x, y: b.y },
    });
  }
  let coverage: GkAnalysis["coverage"];
  if (path.length) {
    const mx = path.reduce((s, p) => s + p.x, 0) / path.length;
    const my = path.reduce((s, p) => s + p.y, 0) / path.length;
    coverage = {
      x: Math.round(mx * 1000) / 1000,
      y: Math.round(my * 1000) / 1000,
      rx: 0.12,
      ry: 0.16,
    };
  }
  return {
    available: true,
    playerName: gk.playerName,
    teamSide: gk.teamSide,
    path,
    currentPosition: path.length ? { x: path[path.length - 1].x, y: path[path.length - 1].y } : undefined,
    ballPoints,
    shotArrows,
    coverage,
    notes: [
      "أسهم اتجاه الكرة مشتقة من حركات الكرة المرصودة بين اللقطات (لا سرعة ولا مسافة مزعومة).",
      "مساحة التغطية تقديرية بوحدات إطار الكاميرا [0-1] وليست أمتاراً حقيقية.",
      ...(coverage ? [] : ["لا توجد نقاط موقع كافية للحارس داخل النطاق لرسم المسار."]),
    ],
  };
}

// ---------------------------------------------------------------------------
// Window helper from job bounds (clamped to observed snapshot range)
// ---------------------------------------------------------------------------

export function defaultVisualWindow(
  timeline: AnnotationTimeline
): { start: number; end: number } {
  if (!timeline.hasData) return { start: 0, end: 0 };
  return { start: timeline.minT, end: timeline.maxT };
}
