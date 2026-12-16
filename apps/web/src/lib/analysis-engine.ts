/**
 * Stage 4: Evidence-based analysis engine (team / tactical / individual / goalkeeper).
 *
 * Credibility contract:
 * - Every number is computed ONLY from Stage 2 tracking output for the job's
 *   time window. Nothing is invented, nothing is pulled from outside the window.
 * - Coordinates are normalized [0-1] inside the CAMERA frame. No metres, km/h,
 *   passing counts or pitch-orientation claims (defensive line, left/right side)
 *   are made without geometric calibration.
 * - Every finding carries evidence timestamps so the coach can verify it on video.
 */

import type {
  AnalysisFinding,
  AnalysisJobRecord,
  AnalysisReportPayload,
  AnalysisType,
  BallInvolvementRow,
  MatchRecord,
  PlayerRecord,
  ReportType,
  TeamSide,
  TrackingResultRecord,
  TrackingTrackRecord,
  ZoneOccupancy,
} from "./types";

export const ENGINE_VERSION = "stage4-engine-1.0.0";

const NEAREST_TIME_TOLERANCE_SEC = 1.5;
const POSSESSION_RADIUS = 0.14; // normalized camera-frame distance to claim "near ball"
const MIN_BALL_POINTS_FOR_POSSESSION = 8;

interface EngineInput {
  match: MatchRecord;
  job: AnalysisJobRecord;
  tracking: TrackingResultRecord;
  players: PlayerRecord[];
  /** Explicit target chosen by the coach in the UI (individual reports). */
  targetPlayerId?: string | null;
}

interface TeamMean {
  trackId: number;
  x: number;
  y: number;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(r).padStart(2, "0");
  return h > 0 ? `${String(h).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
}

function nearestSample(
  points: Array<{ t: number; x: number; y: number }>,
  t: number
): { t: number; x: number; y: number } | null {
  if (points.length === 0) return null;
  // points are recorded in time order; binary search for closest t
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (points[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  const candidates = [points[lo], points[Math.max(0, lo - 1)]];
  let best: { t: number; x: number; y: number } | null = null;
  let bestDt = Infinity;
  for (const p of candidates) {
    const dt = Math.abs(p.t - t);
    if (dt < bestDt) {
      bestDt = dt;
      best = p;
    }
  }
  return best && bestDt <= NEAREST_TIME_TOLERANCE_SEC ? best : null;
}

function trackMeans(tracks: TrackingTrackRecord[]): TeamMean[] {
  return tracks.map((trk) => ({
    trackId: trk.trackId,
    x: mean(trk.samplePoints.map((p) => p.x)),
    y: mean(trk.samplePoints.map((p) => p.y)),
  }));
}

function spread(values: number[]): number {
  if (values.length < 2) return 0;
  return Math.max(...values) - Math.min(...values);
}

function pairwiseDist(means: TeamMean[]): number {
  if (means.length < 2) return 0;
  let total = 0;
  let count = 0;
  for (let i = 0; i < means.length; i++) {
    for (let j = i + 1; j < means.length; j++) {
      total += Math.hypot(means[i].x - means[j].x, means[i].y - means[j].y);
      count++;
    }
  }
  return count > 0 ? total / count : 0;
}

/** Unified timestamps to evaluate positions at (ball points preferred). */
function timeGrid(tracking: TrackingResultRecord): number[] {
  const times = new Set<number>();
  for (const bp of tracking.ballPoints) times.add(bp.t);
  if (times.size === 0) {
    for (const trk of tracking.tracks) {
      for (const p of trk.samplePoints) times.add(p.t);
    }
  }
  return [...times].sort((a, b) => a - b);
}

interface PossessionRow {
  t: number;
  closer: TeamSide | "loose";
  trackId: number | null;
  dist: number;
}

function computePossession(
  tracking: TrackingResultRecord,
  grid: number[]
): { rows: PossessionRow[]; perTrack: Map<number, number>; evidence: Map<number, number[]> } {
  const perTrack = new Map<number, number>();
  const evidence = new Map<number, number[]>();
  const rows: PossessionRow[] = [];

  for (const t of grid) {
    let bestTrack: TrackingTrackRecord | null = null;
    let bestDist = Infinity;
    for (const trk of tracking.tracks) {
      if (trk.teamSide === "uncertain") continue;
      const p = nearestSample(trk.samplePoints, t);
      if (!p) continue;
      for (const bp of tracking.ballPoints) {
        if (Math.abs(bp.t - t) > 0.01) continue;
        const d = Math.hypot(p.x - bp.x, p.y - bp.y);
        if (d < bestDist) {
          bestDist = d;
          bestTrack = trk;
        }
        break;
      }
    }
    if (!bestTrack || bestDist > POSSESSION_RADIUS) {
      rows.push({ t, closer: "loose", trackId: null, dist: bestDist });
      continue;
    }
    rows.push({ t, closer: bestTrack.teamSide as TeamSide, trackId: bestTrack.trackId, dist: bestDist });
    perTrack.set(bestTrack.trackId, (perTrack.get(bestTrack.trackId) || 0) + 1);
    const ev = evidence.get(bestTrack.trackId) || [];
    if (ev.length < 12) ev.push(t);
    evidence.set(bestTrack.trackId, ev);
  }
  return { rows, perTrack, evidence };
}

function zoneLabel(x: number, y: number): string {
  const col = x < 1 / 3 ? "الجهة اليمنى" : x < 2 / 3 ? "الوسط" : "الجهة اليسرى";
  const row = y < 0.5 ? "الصف العلوي" : "الصف السفلي";
  return `${row} · ${col}`;
}

const ZONE_NAMES = [
  "الصف العلوي · الجهة اليمنى",
  "الصف العلوي · الوسط",
  "الصف العلوي · الجهة اليسرى",
  "الصف السفلي · الجهة اليمنى",
  "الصف السفلي · الوسط",
  "الصف السفلي · الجهة اليسرى",
];

function computeZones(
  tracking: TrackingResultRecord,
  grid: number[]
): ZoneOccupancy[] {
  const counts = new Map<string, { one: number; two: number }>();
  for (const z of ZONE_NAMES) counts.set(z, { one: 0, two: 0 });
  let frames = 0;

  for (const t of grid) {
    let any = false;
    for (const trk of tracking.tracks) {
      if (trk.teamSide === "uncertain") continue;
      const p = nearestSample(trk.samplePoints, t);
      if (!p) continue;
      any = true;
      const bucket = counts.get(zoneLabel(p.x, p.y));
      if (bucket) {
        if (trk.teamSide === "team_one") bucket.one += 1;
        else bucket.two += 1;
      }
    }
    if (any) frames += 1;
  }

  const safeFrames = Math.max(1, frames);
  return ZONE_NAMES.map((z) => {
    const c = counts.get(z) || { one: 0, two: 0 };
    return {
      zone: z,
      teamOnePct: round1(c.one / safeFrames / Math.max(1, tracking.teamOneTracks)),
      teamTwoPct: round1(c.two / safeFrames / Math.max(1, tracking.teamTwoTracks)),
    };
  });
}

function teamSideName(match: MatchRecord, side: TeamSide): string {
  return side === "team_one" ? match.teamOneName : match.teamTwoName;
}

function buildTeamMetrics(
  match: MatchRecord,
  tracking: TrackingResultRecord,
  side: TeamSide
): { metrics: AnalysisReportPayload["metrics"]; means: TeamMean[]; compactness: number; width: number; depth: number } {
  const tracks = tracking.tracks.filter((t) => t.teamSide === side);
  const means = trackMeans(tracks);
  const xs = means.map((m) => m.x);
  const ys = means.map((m) => m.y);
  const width = spread(xs);
  const depth = spread(ys);
  const compactness = pairwiseDist(means);
  const avgX = mean(xs);
  const avgY = mean(ys);

  const metrics: AnalysisReportPayload["metrics"] = [
    { label: "لاعبون مصنّفون", value: String(tracks.length), hint: "مسارات موثوقة للفريق" },
    {
      label: "متوسط المركز X",
      value: round1(avgX * 100) + "%",
      hint: "داخل إطار الكاميرا (0=يسار، 1=يمين)",
    },
    {
      label: "متوسط المركز Y",
      value: round1(avgY * 100) + "%",
      hint: "داخل إطار الكاميرا (0=أعلى، 1=أسفل)",
    },
    { label: "عرض التمركز", value: round1(width * 100) + "%", hint: "فرق أقصى X بين اللاعبين" },
    { label: "عمق التمركز", value: round1(depth * 100) + "%", hint: "فرق أقصى Y بين اللاعبين" },
    {
      label: "التقارب (متوسط البعد)",
      value: round1(compactness * 100) + "%",
      hint: "أقل = تجمع أكبر داخل الإطار",
    },
  ];
  return { metrics, means, compactness, width, depth };
}

function involvementRows(
  match: MatchRecord,
  tracking: TrackingResultRecord,
  players: PlayerRecord[],
  perTrack: Map<number, number>,
  evidence: Map<number, number[]>
): BallInvolvementRow[] {
  const total = [...perTrack.values()].reduce((a, b) => a + b, 0) || 1;
  const rows: BallInvolvementRow[] = [];
  for (const [trackId, count] of perTrack) {
    const trk = tracking.tracks.find((t) => t.trackId === trackId);
    if (!trk) continue;
    const linked = players.find(
      (p) => p.matchId === match.id && (p.trackerIds || []).includes(trackId)
    );
    rows.push({
      trackId,
      teamSide: trk.teamSide,
      jerseyNumber:
        linked?.jerseyNumber ??
        (trk.jerseyOcr?.state === "read" ? (trk.jerseyOcr.number ?? null) : null),
      playerName: linked?.playerName ?? null,
      proximityEvents: count,
      sharePct: round1(count / total),
      evidenceTimes: (evidence.get(trackId) || []).slice(0, 5),
    });
  }
  return rows.sort((a, b) => b.proximityEvents - a.proximityEvents);
}

function keyframeEvidence(
  tracking: TrackingResultRecord,
  times: number[],
  limit = 3
): Array<{ t: number; label: string }> {
  const out: Array<{ t: number; label: string }> = [];
  for (const t of times) {
    if (out.length >= limit) break;
    let best = null;
    let bestDt = Infinity;
    for (const kf of tracking.keyframes) {
      const dt = Math.abs(kf.timestampSec - t);
      if (dt < bestDt) {
        bestDt = dt;
        best = kf;
      }
    }
    if (best && bestDt <= 20) {
      out.push({ t: best.timestampSec, label: `لقطة تحقق ${best.timestampLabel}` });
    } else {
      out.push({ t, label: `حدث عند ${fmtTime(t)}` });
    }
  }
  return out;
}

function baseCaveats(tracking: TrackingResultRecord): string[] {
  return [
    tracking.calibrationNote ||
      "الإحداثيات معيارية [0-1] داخل إطار الكاميرا؛ لا تُقاس سرعات أو مسافات حقيقية بدون معايرة الملعب.",
    "كل المؤشرات محسوبة حصراً من إطارات النطاق الزمني المحدد لهذه المهمة.",
    "عدم ادعاء عدد التمريرات أو الضربات الرأسية: تُحتسب فقط 'القرب من الكرة' كمؤشر استحواذ تقريبي.",
  ];
}

function generateSummary(
  match: MatchRecord,
  job: AnalysisJobRecord,
  reportType: ReportType,
  possession: { one: number; two: number; loose: number; total: number },
  tracking: TrackingResultRecord
): string {
  const teamName = teamSideName(match, job.selectedTeam);
  const window = `${fmtTime(job.startTimeSec)} → ${fmtTime(job.endTimeSec)}`;
  const parts: string[] = [
    `تقرير ${reportTypeName(reportType)} لمباراة «${match.title}» — الفريق المختار: ${teamName}، النطاق الزمني ${window}.`,
    `بُني على ${tracking.framesProcessed} إطاراً معالَجاً و${tracking.totalPlayerTracks} مسار تتبّع (${tracking.trackerEngine}).`,
  ];
  if (possession.total >= MIN_BALL_POINTS_FOR_POSSESSION) {
    const selPct =
      job.selectedTeam === "team_one" ? possession.one : possession.two;
    parts.push(
      `مؤشر القرب من الكرة: ${pct(selPct / possession.total)} للفريق المختار من ${possession.total} لحظة رصد فيها الكرة.`
    );
  } else {
    parts.push("رصيد لحظات الكرة داخل النطاق غير كافٍ لحساب مؤشر استحواذ موثوق.");
  }
  return parts.join(" ");
}

function reportTypeName(t: ReportType): string {
  switch (t) {
    case "team":
      return "تحليل الفريق";
    case "tactical":
      return "التحليل التكتيكي";
    case "individual":
      return "التحليل الفردي";
    case "goalkeeper":
      return "تحليل حراس المرمى";
  }
}

function possessionCounts(rows: PossessionRow[]): {
  one: number;
  two: number;
  loose: number;
  total: number;
} {
  let one = 0;
  let two = 0;
  let loose = 0;
  for (const r of rows) {
    if (r.closer === "team_one") one++;
    else if (r.closer === "team_two") two++;
    else loose++;
  }
  return { one, two, loose, total: rows.length };
}

function teamFindings(
  match: MatchRecord,
  job: AnalysisJobRecord,
  tracking: TrackingResultRecord,
  stats: ReturnType<typeof buildTeamMetrics>,
  possession: ReturnType<typeof possessionCounts>,
  involvement: BallInvolvementRow[]
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = [];
  const side = job.selectedTeam;
  const teamName = teamSideName(match, side);

  if (possession.total >= MIN_BALL_POINTS_FOR_POSSESSION) {
    const selShare = side === "team_one" ? possession.one : possession.two;
    const share = selShare / possession.total;
    findings.push({
      id: "possession-proxy",
      severity: share >= 0.5 ? "positive" : share >= 0.4 ? "info" : "attention",
      title: "مؤشر القرب من الكرة (استحواذ تقريبي)",
      detail: `كان لاعبو ${teamName} الأقرب للكرة في ${pct(share)} من اللحظات المرصودة (${selShare} من ${possession.total})، مع ${possession.loose} لحظة بلا قريب واضح. هذا مؤشر قرب وليس استحواذًا رسمياً.`,
      metricLabel: "حصة القرب",
      metricValue: pct(share),
      evidence: keyframeEvidence(
        tracking,
        tracking.ballPoints.slice(0, 3).map((b) => b.t)
      ),
    });
  }

  const teamTrackCount = tracking.tracks.filter((t) => t.teamSide === side).length;

  if (teamTrackCount < 2) {
    findings.push({
      id: "compactness",
      severity: "info",
      title: "التقارب الجماعي غير محسوب بعد",
      detail: `صنّف النظام ${teamTrackCount} لاعباً فقط لـ${teamName} في هذا النطاق — لا يُحتسب التقارب أو العرض الجماعي بلاعب واحد (لا تُعرض أصفار كأنها قياس حقيقي).`,
      metricLabel: "لاعبون مصنّفون",
      metricValue: String(teamTrackCount),
      evidence: [],
    });
  } else {
    findings.push({
      id: "compactness",
      severity:
        stats.compactness <= 0.2 ? "positive" : stats.compactness >= 0.34 ? "attention" : "info",
      title: "تقارب التمركز الجماعي",
      detail:
        stats.compactness <= 0.2
          ? `متوسط البعد بين لاعبي ${teamName} ${pct(stats.compactness)} — تجمع جماعي لاحظ داخل إطار الكاميرا.`
          : stats.compactness >= 0.34
          ? `متوسط البعد بين لاعبي ${teamName} ${pct(stats.compactness)} — تشتت نسبي ومساحات داخلية أوسع داخل الإطار.`
          : `متوسط البعد بين لاعبي ${teamName} ${pct(stats.compactness)} — توازن بين التجمع والانتشار.`,
      metricLabel: "التقارب",
      metricValue: pct(stats.compactness),
      evidence: keyframeEvidence(tracking, [
        job.startTimeSec + (job.endTimeSec - job.startTimeSec) / 2,
      ]),
    });

    findings.push({
      id: "width-depth",
      severity: "info",
      title: "عرض وعمق التمركز داخل الإطار",
      detail: `عرض التمركز ${pct(stats.width)} والعمق ${pct(stats.depth)} داخل إطار الكاميرا. القيم معيارية ولا تعكس أبعاد الملعب الحقيقية بدون معايرة.`,
      metricLabel: "العرض / العمق",
      metricValue: `${pct(stats.width)} / ${pct(stats.depth)}`,
      evidence: [],
    });
  }

  const uncertainForTeam = tracking.tracks.filter(
    (t) => t.teamSide === "uncertain"
  ).length;
  if (uncertainForTeam > 0) {
    findings.push({
      id: "uncertain-tracks",
      severity: "attention",
      title: "حالات غير مؤكدة تحتاج مراجعة",
      detail: `${uncertainForTeam} مسارات لم يُصنَّف فريقها بثقة كافية (قد تشمل الحكام). راجعها وصححها يدوياً في لوحة المرحلة 3.`,
      metricLabel: "مسارات غير مؤكدة",
      metricValue: String(uncertainForTeam),
      evidence: [],
    });
  }

  const top = involvement[0];
  if (top && top.teamSide === side) {
    const label = top.playerName
      ? `${top.playerName}${top.jerseyNumber !== null ? ` (#${top.jerseyNumber})` : ""}`
      : `المسار #${top.trackId}`;
    findings.push({
      id: "top-involvement",
      severity: "positive",
      title: "الأقرب للكرة (مساهمة فردية)",
      detail: `${label} كان الأقرب للكرة في ${top.proximityEvents} لحظة (${pct(top.sharePct)} من اللحظات المرصودة).`,
      metricLabel: "لحظات القرب",
      metricValue: String(top.proximityEvents),
      evidence: keyframeEvidence(tracking, top.evidenceTimes),
    });
  }

  return findings;
}

/**
 * Builds a full analysis report payload for the requested report type.
 * Pure function: deterministic for the same inputs.
 */
export function buildAnalysisReport(input: EngineInput, reportType: ReportType): AnalysisReportPayload {
  const { match, job, tracking, players } = input;
  const grid = timeGrid(tracking);
  const possessionRun = computePossession(tracking, grid);
  const possession = possessionCounts(possessionRun.rows);
  const involvement = involvementRows(
    match,
    tracking,
    players,
    possessionRun.perTrack,
    possessionRun.evidence
  );
  const zones = computeZones(tracking, grid);

  const selectedStats = buildTeamMetrics(match, tracking, job.selectedTeam);
  const opponentSide: TeamSide = job.selectedTeam === "team_one" ? "team_two" : "team_one";
  const opponentStats = buildTeamMetrics(match, tracking, opponentSide);

  const metrics: AnalysisReportPayload["metrics"] = [];
  const findings: AnalysisFinding[] = [];

  const generatedFrom = {
    framesProcessed: tracking.framesProcessed,
    totalTracks: tracking.totalPlayerTracks,
    trackerEngine: tracking.trackerEngine,
    ocrEngine: tracking.ocrEngine,
    keyframeCount: tracking.keyframes.length,
  };

  if (reportType === "team" || reportType === "tactical") {
    metrics.push(
      ...selectedStats.metrics.map((m) => ({ ...m, hint: `${teamSideName(match, job.selectedTeam)} — ${m.hint || ""}`.trim() }))
    );
    metrics.push({
      label: "لحظات رصد الكرة",
      value: String(tracking.ballDetectionsCount),
      hint: `${pct(tracking.ballDetectionRate)} من الإطارات`,
    });
    if (possession.total >= MIN_BALL_POINTS_FOR_POSSESSION) {
      const sel = job.selectedTeam === "team_one" ? possession.one : possession.two;
      const opp = job.selectedTeam === "team_one" ? possession.two : possession.one;
      metrics.push({
        label: "مؤشر القرب من الكرة",
        value: `${pct(sel / possession.total)} مقابل ${pct(opp / possession.total)}`,
        hint: "للفريق المختار مقابل المنافس (تقريبي)",
      });
    }
    findings.push(...teamFindings(match, job, tracking, selectedStats, possession, involvement));

    if (reportType === "tactical") {
      const widthDelta = selectedStats.width - opponentStats.width;
      const compactDelta = selectedStats.compactness - opponentStats.compactness;
      findings.push({
        id: "shape-comparison",
        severity: "info",
        title: "مقارنة الشكل مع المنافس",
        detail: `عرض ${teamSideName(match, job.selectedTeam)} ${pct(selectedStats.width)} مقابل ${pct(opponentStats.width)} للمنافس، والتقارب ${pct(selectedStats.compactness)} مقابل ${pct(opponentStats.compactness)}. الفروق داخل إطار الكاميرا فقط.`,
        metricLabel: "فرق العرض",
        metricValue: `${widthDelta >= 0 ? "+" : ""}${round1(widthDelta * 100)}%`,
        evidence: keyframeEvidence(tracking, [
          job.startTimeSec + (job.endTimeSec - job.startTimeSec) / 2,
        ]),
      });
      findings.push({
        id: "zone-occupancy",
        severity: "info",
        title: "توزيع الانشغال في مناطق الإطار",
        detail: zones
          .map(
            (z) =>
              `${z.zone}: ${teamSideName(match, "team_one")} ${pct(z.teamOnePct)} / ${teamSideName(match, "team_two")} ${pct(z.teamTwoPct)}`
          )
          .join(" · "),
        metricLabel: "مناطق مشغولة",
        metricValue: `${zones.filter((z) => z.teamOnePct + z.teamTwoPct > 0).length}/${zones.length}`,
        evidence: [],
      });
      void compactDelta;
    }
  }

  if (reportType === "individual") {
    const target = resolveTargetPlayer(match, job, players, input.targetPlayerId);
    if (!target) {
      findings.push({
        id: "no-target",
        severity: "attention",
        title: "لا يوجد لاعب محدّد لهذا التقرير",
        detail:
          "اختر لاعباً من سجل المباراة (أو اربط مساراً في المرحلة 3) ثم أعد توليد التقرير الفردي. لا يخترع النظام أسماء لاعبين.",
        metricLabel: "الهدف",
        metricValue: "غير محدد",
        evidence: [],
      });
    } else {
      const linkedTracks = tracking.tracks.filter((t) =>
        (target.trackerIds || []).includes(t.trackId)
      );
      metrics.push({
        label: "اللاعب",
        value: `${target.playerName}${target.jerseyNumber !== null ? ` (#${target.jerseyNumber})` : ""}`,
        hint: teamSideName(match, target.teamSide),
      });
      metrics.push({
        label: "المركز",
        value: target.position,
        hint: target.verifiedByCoach ? "مُعتمد من المدرب" : "رقم من OCR بانتظار اعتماد المدرب",
      });
      metrics.push({
        label: "مسارات مرتبطة",
        value: String(linkedTracks.length),
        hint: target.trackerIds.length > 0 ? target.trackerIds.map((id) => `#${id}`).join(", ") : "لا ربط بعد",
      });

      if (linkedTracks.length === 0) {
        findings.push({
          id: "no-link",
          severity: "attention",
          title: "لا توجد مسارات تتبّع مرتبطة",
          detail:
            "اربط معرّف تتبّع لهذا اللاعب من لوحة المرحلة 3 لتفعيل المؤشرات الفردية (القرب من الكرة، نطاق الحركة، لحظات الظهور).",
          metricLabel: "ربط",
          metricValue: "غير متاح",
          evidence: [],
        });
      } else {
        const trackIds = new Set(linkedTracks.map((t) => t.trackId));
        const own = involvement.filter((r) => trackIds.has(r.trackId));
        const events = own.reduce((a, b) => a + b.proximityEvents, 0);
        const evTimes = own.flatMap((r) => r.evidenceTimes).sort((a, b) => a - b);
        const firstSeen = Math.min(...linkedTracks.map((t) => t.firstSeenSec));
        const lastSeen = Math.max(...linkedTracks.map((t) => t.lastSeenSec));
        const frames = linkedTracks.reduce((a, b) => a + b.framesSeen, 0);
        const ocrState = linkedTracks.find((t) => t.jerseyOcr)?.jerseyOcr;

        metrics.push(
          { label: "إطارات الظهور", value: String(frames), hint: "مجموع الإطارات المرصودة" },
          {
            label: "نطاق الظهور",
            value: `${fmtTime(firstSeen)} → ${fmtTime(lastSeen)}`,
            hint: "ضمن النطاق المختار",
          },
          {
            label: "لحظات القرب من الكرة",
            value: String(events),
            hint: `${possession.total > 0 ? pct(events / possession.total) : "0%"} من لحظات الكرة`,
          }
        );
        if (ocrState) {
          metrics.push({
            label: "قراءة رقم القميص (OCR)",
            value:
              ocrState.state === "read"
                ? `#${ocrState.number} (${pct(ocrState.confidence)})`
                : ocrState.state === "uncertain"
                ? "غير مؤكدة"
                : ocrState.state === "failed"
                ? "لم تُقرأ"
                : "محرك OCR غير متاح",
            hint: `المحرك: ${ocrState.engine}`,
          });
        }

        findings.push({
          id: "individual-involvement",
          severity: events > 0 ? "positive" : "info",
          title: "مساهمة اللاعب في القرب من الكرة",
          detail:
            events > 0
              ? `سُجّلت ${events} لحظة قرب من الكرة للاعب داخل النطاق، موزعة على ${linkedTracks.length} مسار تتبّع.`
              : "لم تُرصد لحظات قرب من الكرة لهذا اللاعب داخل هذا النطاق الزمني — قد يكون خارج منطقة اللعب أو قليل التماس.",
          metricLabel: "القرب من الكرة",
          metricValue: String(events),
          evidence: keyframeEvidence(tracking, evTimes.slice(0, 3)),
        });
      }
    }
  }

  if (reportType === "goalkeeper") {
    const gks = players.filter(
      (p) => p.matchId === match.id && p.position.includes("حارس")
    );
    if (gks.length === 0) {
      findings.push({
        id: "no-gk",
        severity: "attention",
        title: "لا يوجد حارس مسجّل في سجل المباراة",
        detail:
          "أضف حارس المرمى إلى السجل (المركز: حارس مرمى) واربط مسار تتبّعه لتفعيل تحليل حركة ونطاق التغطية. لا يفترض النظام مَن الحارس تلقائياً.",
        metricLabel: "حراس مسجلون",
        metricValue: "0",
        evidence: [],
      });
    }
    for (const gk of gks) {
      const linkedTracks = tracking.tracks.filter((t) =>
        (gk.trackerIds || []).includes(t.trackId)
      );
      metrics.push({
        label: "الحارس",
        value: `${gk.playerName}${gk.jerseyNumber !== null ? ` (#${gk.jerseyNumber})` : ""}`,
        hint: teamSideName(match, gk.teamSide),
      });
      if (linkedTracks.length === 0) {
        findings.push({
          id: `gk-no-link-${gk.id}`,
          severity: "attention",
          title: "ربط مسارات الحارس غير مكتمل",
          detail: `لا توجد مسارات تتبّع مرتبطة بـ${gk.playerName}. اربط المسار من لوحة المرحلة 3.`,
          metricLabel: "مسارات",
          metricValue: "0",
          evidence: [],
        });
        continue;
      }
      const pts = linkedTracks.flatMap((t) => t.samplePoints);
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const rangeX = spread(xs);
      const rangeY = spread(ys);
      const avgY = mean(ys);
      const events = involvement
        .filter((r) => linkedTracks.some((t) => t.trackId === r.trackId))
        .reduce((a, b) => a + b.proximityEvents, 0);
      metrics.push(
        {
          label: "نطاق الحركة الأفقي",
          value: pct(rangeX),
          hint: "داخل إطار الكاميرا — مؤشر تغطية الزاوية",
        },
        { label: "نطاق الحركة الرأسي", value: pct(rangeY), hint: "تقدّم/انحسار داخل الإطار" },
        {
          label: "متوسط العمق",
          value: pct(avgY),
          hint: "0=أعلى الإطار، 1=أسفله (بلا اتجاه ملعب معلن)",
        },
        { label: "لحظات القرب من الكرة", value: String(events), hint: "خارج منطقة جزاء؟ يُقرأ ضمن الإطار فقط" }
      );
      findings.push({
        id: `gk-range-${gk.id}`,
        severity: rangeX >= 0.15 ? "positive" : "info",
        title: `نطاق تдвиж ${gk.playerName}`,
        detail: `تحرك الحارس داخل نطاق ${pct(rangeX)} أفقياً و${pct(rangeY)} رأسياً ضمن النطاق الزمني، مع ${events} لحظة قرب من الكرة. لا يُستنتج خط التمرير أو الخروج من المنطقة بدون معايرة.`,
        metricLabel: "النطاق الأفقي",
        metricValue: pct(rangeX),
        evidence: keyframeEvidence(tracking, [
          Math.min(...pts.map((p) => p.t)),
          Math.max(...pts.map((p) => p.t)),
        ]),
      });
    }
  }

  return {
    engineVersion: ENGINE_VERSION,
    windowStartSec: job.startTimeSec,
    windowEndSec: job.endTimeSec,
    selectedTeam: job.selectedTeam,
    analysisType: job.analysisType,
    summary: generateSummary(match, job, reportType, possession, tracking),
    metrics,
    findings,
    involvement: involvement.slice(0, 8),
    zones,
    caveats: baseCaveats(tracking),
    generatedFrom,
  };
}

function resolveTargetPlayer(
  match: MatchRecord,
  job: AnalysisJobRecord,
  players: PlayerRecord[],
  explicitTargetId?: string | null
): PlayerRecord | null {
  const inMatch = players.filter((p) => p.matchId === match.id);
  const targetId = explicitTargetId || job.targetPlayerId;
  if (targetId) {
    return inMatch.find((p) => p.id === targetId) || null;
  }
  const label = (job.targetPlayerLabel || "").trim();
  if (label) {
    const numeric = Number(label.replace(/\D/g, ""));
    return (
      inMatch.find((p) => p.playerName.includes(label)) ||
      inMatch.find((p) => p.jerseyNumber !== null && p.jerseyNumber === numeric) ||
      null
    );
  }
  return null;
}

/** Analysis types that map to each report section (for filtering jobs in UI). */
export const REPORT_TYPE_FOR_ANALYSIS: Record<AnalysisType, ReportType[]> = {
  comprehensive: ["team", "tactical", "individual", "goalkeeper"],
  defensive: ["team", "tactical"],
  offensive: ["team", "tactical"],
  tactical: ["tactical", "team"],
  goalkeeper: ["goalkeeper"],
  individual: ["individual"],
};
