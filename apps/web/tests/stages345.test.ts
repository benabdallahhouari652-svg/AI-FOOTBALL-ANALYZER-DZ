import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Isolate test database & storage BEFORE touching lib modules
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dz-stage345-test-"));
process.env.LOCAL_DATA_DIR = path.join(tmpRoot, "data");
process.env.LOCAL_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.AUTH_SESSION_SECRET = "test-session-secret-0123456789abcdef";

import { answerLocally, type AssistantContext } from "../src/lib/assistant";
import { buildAnalysisReport } from "../src/lib/analysis-engine";
import { registerLocalUser } from "../src/lib/auth";
import { closeDb, getDb } from "../src/lib/db";
import {
  createMatchWithInitialJob,
  createOrUpdatePlayer,
  linkTrackToPlayer,
  unlinkTrackFromPlayer,
  updatePlayerDetails,
} from "../src/lib/repository";
import type {
  AnalysisJobRecord,
  MatchRecord,
  PlayerRecord,
  TrackingResultRecord,
} from "../src/lib/types";

test.after(() => {
  closeDb();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

// ---------- Fixtures ----------

async function seedMatch(ownerId: string): Promise<{
  match: MatchRecord;
  job: AnalysisJobRecord;
}> {
  const chunk = Buffer.alloc(64 * 1024, 0x41);
  const { initUploadSession, saveUploadChunk, finalizeUploadSession } = await import(
    "../src/lib/video-storage"
  );
  const session = initUploadSession({
    ownerId,
    filename: "stage345_match.mp4",
    mimeType: "video/mp4",
    totalSizeBytes: chunk.length,
    chunkSizeBytes: chunk.length,
  });
  saveUploadChunk({ uploadId: session.id, ownerId, chunkIndex: 0, data: chunk });
  const finalized = await finalizeUploadSession(session.id, ownerId);
  const match = await createMatchWithInitialJob({
    ownerId,
    uploadId: finalized.id,
    title: "مباراة اختبار المراحل",
    teamOneName: "الخضر",
    teamOneColor: "#10b981",
    teamTwoName: "الحمر",
    teamTwoColor: "#ef4444",
    selectedTeam: "team_one",
    videoDurationSec: 600,
    startTimeSec: 30,
    endTimeSec: 150,
    analysisType: "tactical",
    targetScope: "all_players",
  });
  const job = match.jobs[0];
  return { match, job };
}

function makeTracking(ownerId: string, jobId: string): TrackingResultRecord {
  const teamOnePoints = Array.from({ length: 11 }, (_, i) => ({
    t: i,
    x: 0.3 + (i % 3) * 0.02,
    y: 0.5 + (i % 2) * 0.02,
  }));
  const teamTwoPoints = Array.from({ length: 11 }, (_, i) => ({
    t: i,
    x: 0.7 + (i % 3) * 0.02,
    y: 0.45 + (i % 2) * 0.02,
  }));
  const uncertainPoints = Array.from({ length: 11 }, (_, i) => ({
    t: i,
    x: 0.5,
    y: 0.5,
  }));
  const ballPoints = Array.from({ length: 10 }, (_, i) => ({
    t: i,
    x: 0.31 + (i % 3) * 0.02,
    y: 0.51,
    confidence: 0.9,
  }));

  const payload = {
    trackerEngine: "bytetrack",
    modelName: "yolov8n",
    ocrEngine: "easyocr",
    sampleFps: 2,
    videoResolution: { width: 1280, height: 720, nativeFps: 25 },
    framesProcessed: 40,
    totalPlayerTracks: 3,
    teamOneTracks: 1,
    teamTwoTracks: 1,
    uncertainTracks: 1,
    ballDetectionsCount: 10,
    ballDetectionRate: 0.9,
    keyframes: [
      {
        filename: "frame_00000_5s.jpg",
        timestampSec: 5,
        timestampLabel: "00:05",
        playersCount: 3,
        ballDetected: true,
      },
    ],
    tracks: [
      {
        trackId: 1,
        teamSide: "team_one",
        teamConfidence: 0.9,
        avgJerseyHex: "#10b981",
        framesSeen: 40,
        firstSeenSec: 0,
        lastSeenSec: 10,
        samplePoints: teamOnePoints,
        bestFrameFilename: "frame_00000_5s.jpg",
        jerseyOcr: {
          state: "read",
          number: 10,
          confidence: 0.87,
          samples: 6,
          readSamples: 5,
          engine: "easyocr",
          cropFilename: "ocr_track_1.jpg",
        },
      },
      {
        trackId: 2,
        teamSide: "team_two",
        teamConfidence: 0.88,
        avgJerseyHex: "#ef4444",
        framesSeen: 38,
        firstSeenSec: 0,
        lastSeenSec: 10,
        samplePoints: teamTwoPoints,
        bestFrameFilename: null,
        jerseyOcr: {
          state: "uncertain",
          number: 7,
          confidence: 0.41,
          samples: 5,
          readSamples: 4,
          engine: "easyocr",
          cropFilename: "ocr_track_2.jpg",
        },
      },
      {
        trackId: 3,
        teamSide: "uncertain",
        teamConfidence: 0.3,
        avgJerseyHex: "#3b82f6",
        framesSeen: 20,
        firstSeenSec: 1,
        lastSeenSec: 9,
        samplePoints: uncertainPoints,
        bestFrameFilename: null,
        jerseyOcr: {
          state: "failed",
          number: null,
          confidence: 0,
          samples: 3,
          readSamples: 0,
          engine: "easyocr",
          cropFilename: null,
        },
      },
    ],
    uncertainCases: [
      {
        trackId: 2,
        reasons: ["ocr_uncertain"],
        teamSide: "team_two",
        jerseyOcrState: "uncertain",
      },
      {
        trackId: 3,
        reasons: ["team_unclassified", "ocr_failed"],
        teamSide: "uncertain",
        jerseyOcrState: "failed",
      },
    ],
    ballPoints,
    calibrationNote:
      "الإحداثيات معيارية [0-1] داخل إطار الكاميرا؛ لا يتم ادعاء قياس سرعة أو مسافة حقيقية.",
    createdAt: new Date().toISOString(),
    jobId,
  } satisfies TrackingResultRecord;

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR REPLACE INTO tracking_results (
      job_id, owner_id, tracker_engine, model_name, sample_fps,
      video_resolution_json, frames_processed, total_player_tracks,
      team_one_tracks, team_two_tracks, uncertain_tracks,
      ball_detections_count, ball_detection_rate,
      keyframes_json, tracks_json, ball_points_json, calibration_note, created_at,
      ocr_engine, uncertain_cases_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    jobId,
    ownerId,
    payload.trackerEngine,
    payload.modelName,
    payload.sampleFps,
    JSON.stringify(payload.videoResolution),
    payload.framesProcessed,
    payload.totalPlayerTracks,
    payload.teamOneTracks,
    payload.teamTwoTracks,
    payload.uncertainTracks,
    payload.ballDetectionsCount,
    payload.ballDetectionRate,
    JSON.stringify(payload.keyframes),
    JSON.stringify(payload.tracks),
    JSON.stringify(payload.ballPoints),
    payload.calibrationNote,
    now,
    payload.ocrEngine,
    JSON.stringify(payload.uncertainCases)
  );

  return payload;
}

// ---------- Stage 4: analysis engine ----------

test("stage4 engine computes deterministic evidence-based team report", async () => {
  const user = registerLocalUser({
    email: "engine@dz.football",
    password: "password1234",
    fullName: "مدرب المحرك",
  });
  const { match, job } = await seedMatch(user.id);
  const tracking = makeTracking(user.id, job.id);
  const players: PlayerRecord[] = [];

  const report = buildAnalysisReport({ match, job, tracking, players }, "team");

  assert.ok(report.summary.includes("مباراة اختبار المراحل"));
  assert.equal(report.windowStartSec, 30);
  assert.equal(report.windowEndSec, 150);
  assert.ok(report.metrics.length >= 5);
  assert.ok(report.findings.length >= 3);
  assert.equal(report.zones.length, 6);
  assert.ok(report.caveats.length >= 3);

  // Possession proxy: all ball points nearest to team_one track #1
  const possession = report.findings.find((f) => f.id === "possession-proxy");
  assert.ok(possession, "possession finding must exist with 8+ ball points");
  assert.equal(possession.metricValue, "100%");

  // Top involvement must be track 1 with evidence timestamps
  assert.equal(report.involvement[0].trackId, 1);
  assert.ok(report.involvement[0].proximityEvents >= 8);
  assert.ok(report.involvement[0].evidenceTimes.length > 0);

  // Uncertain tracks surfaced, never hidden
  const uncertain = report.findings.find((f) => f.id === "uncertain-tracks");
  assert.ok(uncertain, "uncertain tracks must be reported");
  assert.equal(uncertain.metricValue, "1");

  // Determinism: same inputs -> identical payload
  const again = buildAnalysisReport({ match, job, tracking, players }, "team");
  assert.equal(JSON.stringify(report), JSON.stringify(again));
});

test("stage4 individual report refuses to invent a target player", async () => {
  const user = registerLocalUser({
    email: "individual@dz.football",
    password: "password1234",
    fullName: "محلل فردي",
  });
  const { match, job } = await seedMatch(user.id);
  const tracking = makeTracking(user.id, job.id);

  const empty = buildAnalysisReport({ match, job, tracking, players: [] }, "individual");
  assert.ok(empty.findings.some((f) => f.id === "no-target"));

  // With a linked roster player the metrics appear
  const player = createOrUpdatePlayer({
    matchId: match.id,
    ownerId: user.id,
    teamSide: "team_one",
    playerName: "رياض",
    jerseyNumber: 10,
    position: "مهاجم",
  });
  const db = getDb();
  db.prepare("UPDATE players SET tracker_ids_json = ? WHERE id = ?").run(
    JSON.stringify([1]),
    player.id
  );
  const players = [{ ...player, trackerIds: [1] }];
  const linked = buildAnalysisReport(
    { match, job, tracking, players, targetPlayerId: player.id },
    "individual"
  );
  assert.ok(!linked.findings.some((f) => f.id === "no-target"));
  assert.ok(linked.findings.some((f) => f.id === "individual-involvement"));
  assert.ok(linked.metrics.some((m) => m.label === "اللاعب"));
  assert.ok(linked.metrics.some((m) => m.label.includes("OCR")));
});

test("stage4 goalkeeper report requires explicit roster registration", async () => {
  const user = registerLocalUser({
    email: "gk@dz.football",
    password: "password1234",
    fullName: "مدرب حراس",
  });
  const { match, job } = await seedMatch(user.id);
  const tracking = makeTracking(user.id, job.id);

  const noGk = buildAnalysisReport({ match, job, tracking, players: [] }, "goalkeeper");
  assert.ok(noGk.findings.some((f) => f.id === "no-gk"));

  const gk = createOrUpdatePlayer({
    matchId: match.id,
    ownerId: user.id,
    teamSide: "team_one",
    playerName: "حاتم",
    jerseyNumber: 1,
    position: "حارس مرمى",
  });
  const db = getDb();
  db.prepare("UPDATE players SET tracker_ids_json = ? WHERE id = ?").run(
    JSON.stringify([1]),
    gk.id
  );
  const withGk = buildAnalysisReport(
    { match, job, tracking, players: [{ ...gk, trackerIds: [1] }] },
    "goalkeeper"
  );
  assert.ok(withGk.metrics.some((m) => m.label === "الحارس"));
  assert.ok(withGk.metrics.some((m) => m.label.includes("نطاق الحركة الأفقي")));
  assert.ok(withGk.findings.some((f) => f.id.startsWith("gk-range-")));
});

// ---------- Stage 3: tracker binding & manual correction ----------

test("stage3 link adopts OCR number as unverified, coach override wins", async () => {
  const user = registerLocalUser({
    email: "link@dz.football",
    password: "password1234",
    fullName: "مدرب الربط",
  });
  const { match, job } = await seedMatch(user.id);
  makeTracking(user.id, job.id);

  const player = createOrUpdatePlayer({
    matchId: match.id,
    ownerId: user.id,
    teamSide: "team_one",
    playerName: "ياسين",
    jerseyNumber: null,
    position: "وسط ميدان",
  });

  // Link: OCR read #10 adopted, but NOT coach-verified
  const linked = linkTrackToPlayer({
    ownerId: user.id,
    jobId: job.id,
    trackId: 1,
    playerId: player.id,
  });
  assert.deepEqual(linked.trackerIds, [1]);
  assert.equal(linked.jerseyNumber, 10);
  assert.equal(linked.verifiedByCoach, false);
  assert.equal(linked.ocrConfidence, 0.87);

  // Explicit coach number overrides OCR and marks verified
  const corrected = linkTrackToPlayer({
    ownerId: user.id,
    jobId: job.id,
    trackId: 1,
    playerId: player.id,
    jerseyNumber: 7,
  });
  assert.equal(corrected.jerseyNumber, 7);
  assert.equal(corrected.verifiedByCoach, true);

  // Manual edit path (PATCH equivalent)
  const edited = updatePlayerDetails({
    id: player.id,
    ownerId: user.id,
    jerseyNumber: 23,
    verifiedByCoach: true,
  });
  assert.equal(edited.jerseyNumber, 23);

  // Invalid jersey rejected
  assert.throws(() =>
    updatePlayerDetails({ id: player.id, ownerId: user.id, jerseyNumber: 120 })
  );

  // Unlink clears the binding but keeps coach data
  const unlinked = unlinkTrackFromPlayer({
    ownerId: user.id,
    playerId: player.id,
    trackId: 1,
  });
  assert.deepEqual(unlinked.trackerIds, []);
  assert.equal(unlinked.jerseyNumber, 23);
});

// ---------- Stage 5: grounded assistant ----------

function makeAssistantContext(
  overrides: Partial<AssistantContext> = {}
): AssistantContext {
  const base: AssistantContext = {
    match: {
      id: "m1",
      ownerId: "u1",
      title: "مباراة المساعد",
      competition: "دوري المحلي",
      matchDate: null,
      notes: "",
      teamOneName: "الخضر",
      teamOneColor: "#10b981",
      teamOneSecondaryColor: "#ffffff",
      teamTwoName: "الحمر",
      teamTwoColor: "#ef4444",
      teamTwoSecondaryColor: "#111827",
      selectedTeam: "team_one",
      videoFilename: "match.mp4",
      videoMimeType: "video/mp4",
      videoFormat: "MP4",
      videoSizeBytes: 1024,
      videoStoragePath: "videos/match.mp4",
      videoDurationSec: 600,
      status: "completed",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    windowLabel: "00:30 → 02:30",
    analysisTypeLabel: "التحليل التكتيكي",
    tracking: null,
    report: null,
    players: [],
  };
  return { ...base, ...overrides };
}

test("stage5 assistant refuses to answer without documented results", () => {
  const res = answerLocally("ما نسبة الاستحواذ؟", makeAssistantContext());
  assert.equal(res.source, "local");
  assert.equal(res.insufficientData, true);
  assert.ok(res.answer.includes("لا توجد نتائج"));
});

test("stage5 assistant answers from evidence with citations", async () => {
  const user = registerLocalUser({
    email: "assistant@dz.football",
    password: "password1234",
    fullName: "مساعد",
  });
  const { match, job } = await seedMatch(user.id);
  const tracking = makeTracking(user.id, job.id);
  const report = buildAnalysisReport({ match, job, tracking, players: [] }, "team");

  const ctx = makeAssistantContext({ tracking, report });

  const counts = answerLocally("كم لاعباً تم تصنيفهم؟", ctx);
  assert.ok(counts.answer.includes("3"));
  assert.ok(counts.answer.includes("غير مؤكدة"));
  assert.equal(counts.insufficientData, undefined);

  const possession = answerLocally("ما نسبة القرب من الكرة للفريق؟", ctx);
  assert.ok(possession.answer.includes("استحواذ تقريبي"));
  assert.ok(possession.answer.includes("30"));

  const ocr = answerLocally("ما قراءات أرقام القمصان؟", ctx);
  assert.ok(ocr.answer.includes("10"));
  assert.ok(ocr.answer.includes("easyocr"));

  const unknown = answerLocally("من فاز بكرة العالم 2026؟", ctx);
  assert.ok(unknown.answer.includes("نتائج المعالجة"));
  assert.equal(unknown.insufficientData, false);
});

test("stage5 local answers are deterministic for the same question", () => {
  const ctx = makeAssistantContext();
  const q = "كم لاعباً تم تصنيفهم؟";
  const a = answerLocally(q, ctx);
  const b = answerLocally(q, ctx);
  assert.equal(a.answer, b.answer);
});
