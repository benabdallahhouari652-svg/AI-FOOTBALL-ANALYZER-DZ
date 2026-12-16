// Stage 6: Visual Analysis Engine tests — credibility gates are the point:
// insufficient data must yield honest "no drawing" outcomes, never fake marks.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildAnnotationTimeline,
  buildGkAnalysis,
  buildHeatmap,
  buildPressureCells,
  buildTacticalLayout,
  buildTrackIndex,
  buildTrails,
  detectPassCandidates,
  detectTransitions,
  sampleVisualFrame,
} from "../src/lib/visual-engine";
import type {
  FrameSnapshot,
  PlayerRecord,
  TrackingResultRecord,
} from "../src/lib/types";

function makeTracking(overrides: Partial<TrackingResultRecord> = {}): TrackingResultRecord {
  return {
    jobId: "job-1",
    trackerEngine: "bytetrack",
    modelName: "yolov8n",
    sampleFps: 2,
    videoResolution: { width: 1280, height: 720, nativeFps: 25 },
    framesProcessed: 4,
    totalPlayerTracks: 2,
    teamOneTracks: 1,
    teamTwoTracks: 1,
    uncertainTracks: 0,
    ballDetectionsCount: 3,
    ballDetectionRate: 0.75,
    keyframes: [],
    tracks: [
      {
        trackId: 1,
        teamSide: "team_one",
        teamConfidence: 0.95,
        avgJerseyHex: "#ffffff",
        framesSeen: 4,
        firstSeenSec: 0,
        lastSeenSec: 3,
        samplePoints: [
          { t: 0, x: 0.2, y: 0.6 },
          { t: 1, x: 0.25, y: 0.62 },
          { t: 2, x: 0.3, y: 0.64 },
          { t: 3, x: 0.35, y: 0.66 },
        ],
        bestFrameFilename: null,
        jerseyOcr: {
          state: "read",
          number: 10,
          confidence: 0.99,
          samples: 3,
          readSamples: 3,
          engine: "easyocr",
        },
      },
      {
        trackId: 2,
        teamSide: "team_two",
        teamConfidence: 0.9,
        avgJerseyHex: "#111827",
        framesSeen: 4,
        firstSeenSec: 0,
        lastSeenSec: 3,
        samplePoints: [
          { t: 0, x: 0.7, y: 0.5 },
          { t: 1, x: 0.68, y: 0.52 },
          { t: 2, x: 0.66, y: 0.54 },
          { t: 3, x: 0.64, y: 0.56 },
        ],
        bestFrameFilename: null,
        jerseyOcr: null,
      },
    ],
    uncertainCases: [],
    ballPoints: [
      { t: 0, x: 0.4, y: 0.5, confidence: 0.9 },
      { t: 1, x: 0.5, y: 0.5, confidence: 0.85 },
      { t: 2, x: 0.6, y: 0.52, confidence: 0.8 },
    ],
    calibrationNote: "معياري",
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function snap(t: number, p: FrameSnapshot["p"], b: FrameSnapshot["b"]): FrameSnapshot {
  return { t, p, b };
}

const NO_PLAYERS: PlayerRecord[] = [];

test("timeline resolves teams + OCR jersey without inventing numbers", () => {
  const tracking = makeTracking();
  const index = buildTrackIndex(tracking, NO_PLAYERS);
  const timeline = buildAnnotationTimeline(tracking, index);
  // makeTracking() has no frameSnapshots yet → honest empty timeline
  assert.equal(timeline.hasData, false);
  const frame = sampleVisualFrame(timeline, 1.5);
  assert.equal(frame.entities.length, 0);

  const withSnaps = makeTracking({
    frameSnapshots: [
      snap(0, [[1, 0.1, 0.5, 0.3, 0.8, 0.95]], [0.38, 0.45, 0.44, 0.52, 0.9]),
      snap(1, [[1, 0.12, 0.5, 0.32, 0.8, 0.95]], null),
    ],
  });
  const tl2 = buildAnnotationTimeline(withSnaps, buildTrackIndex(withSnaps, NO_PLAYERS));
  assert.equal(tl2.hasData, true);
  const at0 = sampleVisualFrame(tl2, 0);
  assert.equal(at0.observed, true);
  assert.equal(at0.entities[0].jersey, 10); // from OCR read
  assert.equal(at0.entities[0].jerseySource, "ocr");
  assert.ok(at0.ball);
  // mid-way → interpolated, flagged estimated (observed=false)
  const mid = sampleVisualFrame(tl2, 0.5);
  assert.equal(mid.observed, false);
  assert.ok(mid.entities[0].bbox.x1 > 0.1 && mid.entities[0].bbox.x1 < 0.12);
});

test("linked jersey overrides OCR (coach authority)", () => {
  const tracking = makeTracking();
  const players: PlayerRecord[] = [
    {
      id: "p1",
      matchId: "m1",
      ownerId: "u1",
      teamSide: "team_one",
      playerName: "لاعب",
      jerseyNumber: 7,
      position: "جناح",
      trackerIds: [1],
      ocrConfidence: 0.99,
      verifiedByCoach: true,
      createdAt: "",
      updatedAt: "",
    },
  ];
  const index = buildTrackIndex(tracking, players);
  assert.equal(index.get(1)?.jersey, 7);
  assert.equal(index.get(1)?.jerseySource, "linked");
});

test("pass candidates require sufficient evidence (no fake passes)", () => {
  // Case A: ball barely moves → NO candidate
  const staticBall = buildAnnotationTimeline(
    makeTracking({
      frameSnapshots: [
        snap(0, [[1, 0.3, 0.5, 0.4, 0.7, 0.9]], [0.4, 0.5, 0.44, 0.55, 0.9]),
        snap(1, [[1, 0.3, 0.5, 0.4, 0.7, 0.9]], [0.41, 0.5, 0.45, 0.55, 0.9]),
      ],
    }),
    buildTrackIndex(makeTracking(), NO_PLAYERS)
  );
  assert.equal(detectPassCandidates(staticBall).candidates.length, 0);

  // Case B: clear move from near T1 to near T2 within 1s → one candidate
  const moving = buildAnnotationTimeline(
    makeTracking({
      frameSnapshots: [
        snap(0, [
          [1, 0.15, 0.4, 0.25, 0.7, 0.95],
          [2, 0.7, 0.4, 0.8, 0.7, 0.9],
        ], [0.2, 0.5, 0.24, 0.56, 0.9]),
        snap(1, [
          [1, 0.15, 0.4, 0.25, 0.7, 0.95],
          [2, 0.7, 0.4, 0.8, 0.7, 0.9],
        ], [0.74, 0.5, 0.78, 0.56, 0.88]),
      ],
    }),
    buildTrackIndex(makeTracking(), NO_PLAYERS)
  );
  const passes = detectPassCandidates(moving);
  assert.equal(passes.candidates.length, 1);
  assert.ok(passes.candidates[0].confidence >= 0.35 && passes.candidates[0].confidence <= 0.92);
  assert.ok(passes.note.includes("مرشحات"));
});

test("tactical lines are gated: <3 players per team → honest reason", () => {
  const tracking = makeTracking(); // 1 player per team
  const index = buildTrackIndex(tracking, NO_PLAYERS);
  const tl = buildAnnotationTimeline(tracking, index);
  const layout = buildTacticalLayout(
    tracking,
    index,
    { start: 0, end: 10 },
    buildPressureCells(tl),
    detectTransitions(tl)
  );
  assert.equal(layout.teamOne.available, false);
  assert.equal(layout.teamTwo.available, false);
  assert.ok(layout.teamOne.reason?.includes("3 لاعبين"));
  assert.equal(layout.teamOne.lines.length, 0);
});

test("tactical lines render with ≥3 players (depth terciles)", () => {
  const base = makeTracking();
  const many = makeTracking({
    tracks: [0, 1, 2, 3].map((i) => ({
      ...base.tracks[0],
      trackId: i + 1,
      samplePoints: [
        { t: 0, x: 0.2 + i * 0.1, y: 0.3 + i * 0.15 },
        { t: 1, x: 0.22 + i * 0.1, y: 0.32 + i * 0.15 },
      ],
    })),
  });
  const index = buildTrackIndex(many, NO_PLAYERS);
  const layout = buildTacticalLayout(many, index, { start: 0, end: 10 }, [], []);
  assert.equal(layout.teamOne.available, true);
  assert.equal(layout.teamOne.lines.length, 3);
  const memberCount = layout.teamOne.lines.reduce((s, l) => s + l.members.length, 0);
  assert.equal(memberCount, 4);
});

test("heatmap counts only observed points inside the window", () => {
  const tracking = makeTracking();
  const heat = buildHeatmap(tracking, (t) => t.teamSide === "team_one", {
    start: 0,
    end: 1.5, // excludes the t=2, t=3 points
  });
  assert.equal(heat.totalPoints, 2);
  assert.ok(heat.maxCount >= 1);
  const outside = buildHeatmap(tracking, () => true, { start: 100, end: 200 });
  assert.equal(outside.totalPoints, 0);
});

test("transitions detected only when nearest-to-ball team changes", () => {
  const tracking = makeTracking();
  const tl = buildAnnotationTimeline(
    makeTracking({
      frameSnapshots: [
        snap(0, [[1, 0.2, 0.5, 0.3, 0.8, 0.9]], [0.24, 0.55, 0.3, 0.62, 0.9]),
        snap(1, [
          [1, 0.2, 0.5, 0.3, 0.8, 0.9],
          [2, 0.3, 0.5, 0.4, 0.8, 0.9],
        ], [0.33, 0.55, 0.38, 0.62, 0.9]),
      ],
    }),
    buildTrackIndex(tracking, NO_PLAYERS)
  );
  const events = detectTransitions(tl);
  assert.equal(events.length, 1);
  assert.equal(events[0].fromTeam, "team_one");
  assert.equal(events[0].toTeam, "team_two");
});

test("trails + arrows require movement (no arrow when static)", () => {
  const tl = buildAnnotationTimeline(
    makeTracking({
      frameSnapshots: [
        snap(0, [[1, 0.2, 0.5, 0.3, 0.8, 0.9]], null),
        snap(1, [[1, 0.2, 0.5, 0.3, 0.8, 0.9]], null),
        snap(2, [[1, 0.2, 0.5, 0.3, 0.8, 0.9]], null),
      ],
    }),
    buildTrackIndex(makeTracking(), NO_PLAYERS)
  );
  const { trails, arrows } = buildTrails(tl, 2, 5);
  assert.equal(trails.get(1)?.length, 3);
  assert.equal(arrows.length, 0); // static → no direction arrow (honest)
});

test("GK analysis: honest unavailable state without registered goalkeeper", () => {
  const analysis = buildGkAnalysis(makeTracking(), NO_PLAYERS, { start: 0, end: 10 });
  assert.equal(analysis.available, false);
  assert.ok(analysis.reason?.includes("حارس"));
});

test("pressure cells only count opponents near the ball", () => {
  const tl = buildAnnotationTimeline(
    makeTracking({
      frameSnapshots: [
        // T2 player right next to the ball → pressure cell; T1 is the nearest → not counted
        snap(0, [
          [1, 0.3, 0.5, 0.36, 0.72, 0.95],
          [2, 0.42, 0.5, 0.48, 0.72, 0.9],
        ], [0.37, 0.55, 0.41, 0.6, 0.9]),
        snap(1, [
          [1, 0.3, 0.5, 0.36, 0.72, 0.95],
          [2, 0.42, 0.5, 0.48, 0.72, 0.9],
        ], [0.37, 0.55, 0.41, 0.6, 0.9]),
      ],
    }),
    buildTrackIndex(makeTracking(), NO_PLAYERS)
  );
  const cells = buildPressureCells(tl, { start: 0, end: 5 });
  assert.ok(cells.length >= 1);
  assert.ok(cells[0].count >= 1);
});
