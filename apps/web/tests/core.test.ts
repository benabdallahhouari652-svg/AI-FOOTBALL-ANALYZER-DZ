import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

// Isolate test database & storage in a temporary folder
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dz-analyzer-test-"));
process.env.LOCAL_DATA_DIR = path.join(tmpRoot, "data");
process.env.LOCAL_STORAGE_DIR = path.join(tmpRoot, "storage");
process.env.AUTH_SESSION_SECRET = "test-session-secret-0123456789abcdef";

import {
  authenticateLocalUser,
  registerLocalUser,
  signSessionToken,
  verifySessionToken,
} from "../src/lib/auth";
import { closeDb } from "../src/lib/db";
import {
  createMatchWithInitialJob,
  createOrUpdatePlayer,
  deleteMatch,
  getDashboardMetrics,
  listMatches,
  listPlayers,
} from "../src/lib/repository";
import {
  estimateKitSeparationScore,
  formatTimeMMSS,
  parseTimeToSeconds,
  validateTimeWindow,
} from "../src/lib/time";
import {
  finalizeUploadSession,
  initUploadSession,
  resolveSafeVideoPath,
  saveUploadChunk,
} from "../src/lib/video-storage";

test.after(() => {
  closeDb();
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test("time formatting, parsing, and window validation", () => {
  assert.equal(formatTimeMMSS(65), "01:05");
  assert.equal(formatTimeMMSS(840), "14:00");
  assert.equal(formatTimeMMSS(3661), "01:01:01");

  assert.equal(parseTimeToSeconds("01:00"), 60);
  assert.equal(parseTimeToSeconds("14:00"), 840);
  assert.equal(parseTimeToSeconds("01:05:10"), 3910);
  assert.equal(parseTimeToSeconds("bad"), null);

  assert.equal(validateTimeWindow(60, 840, 1800).valid, true);
  assert.equal(validateTimeWindow(500, 200, 1800).valid, false);
  assert.equal(validateTimeWindow(60, 2000, 1800).valid, false);

  const highSep = estimateKitSeparationScore("#ffffff", "#111827");
  assert.equal(highSep.level, "high");
  const lowSep = estimateKitSeparationScore("#10b981", "#12b882");
  assert.equal(lowSep.level, "low");
});

test("auth registration, login, and signed session tokens", () => {
  const user = registerLocalUser({
    email: "coach.test@dz.football",
    password: "secretPassword123",
    fullName: "مدرب تجريبي",
    clubName: "نادي الاختبار",
  });
  assert.equal(user.email, "coach.test@dz.football");

  const authed = authenticateLocalUser("coach.test@dz.football", "secretPassword123");
  assert.ok(authed);
  assert.equal(authed.id, user.id);

  assert.equal(authenticateLocalUser("coach.test@dz.football", "wrongpass"), null);

  const token = signSessionToken(user.id);
  assert.equal(verifySessionToken(token), user.id);
  assert.equal(verifySessionToken(`${token}tampered`), null);
  const flipped = token.slice(0, -1) + (token.endsWith("0") ? "1" : "0");
  assert.equal(verifySessionToken(flipped), null);
});

test("chunked video upload, match creation, player roster, and deletion cleanup", async () => {
  const user = registerLocalUser({
    email: "analyst@dz.football",
    password: "password1234",
    fullName: "محلل الأداء",
  });

  // Simulate 2 chunks of a valid MP4 buffer (total 600KB)
  const chunk0 = Buffer.alloc(300 * 1024, 0x41);
  const chunk1 = Buffer.alloc(300 * 1024, 0x42);
  const fullSize = chunk0.length + chunk1.length;

  const session = initUploadSession({
    ownerId: user.id,
    filename: "match_test.mp4",
    mimeType: "video/mp4",
    totalSizeBytes: fullSize,
    chunkSizeBytes: 300 * 1024,
  });

  assert.equal(session.totalChunks, 2);
  saveUploadChunk({ uploadId: session.id, ownerId: user.id, chunkIndex: 0, data: chunk0 });
  saveUploadChunk({ uploadId: session.id, ownerId: user.id, chunkIndex: 1, data: chunk1 });

  const finalized = await finalizeUploadSession(session.id, user.id);
  assert.equal(finalized.status, "completed");
  assert.ok(finalized.finalPath);

  const storedPath = resolveSafeVideoPath(finalized.finalPath);
  assert.equal(fs.statSync(storedPath).size, fullSize);

  // Path traversal rejection
  assert.throws(() => resolveSafeVideoPath("../../etc/passwd"));

  // Create match + time-window job (01:00 to 14:00)
  const match = await createMatchWithInitialJob({
    ownerId: user.id,
    uploadId: finalized.id,
    title: "مباراة اختبار الشوط الأول",
    teamOneName: "الوفاق",
    teamOneColor: "#ffffff",
    teamTwoName: "الشباب",
    teamTwoColor: "#ef4444",
    selectedTeam: "team_one",
    videoDurationSec: 1800,
    startTimeSec: 60,
    endTimeSec: 840,
    analysisType: "tactical",
    targetScope: "all_players",
  });

  assert.equal(match.jobs.length, 1);
  assert.equal(match.jobs[0].startTimeSec, 60);
  assert.equal(match.jobs[0].endTimeSec, 840);

  // Add coach-verified player
  const player = createOrUpdatePlayer({
    matchId: match.id,
    ownerId: user.id,
    teamSide: "team_one",
    playerName: "ياسين",
    jerseyNumber: 8,
    position: "وسط ميدان",
  });
  assert.equal(player.jerseyNumber, 8);
  assert.equal(listPlayers(user.id, match.id).length, 1);

  const metrics = getDashboardMetrics(user.id);
  assert.equal(metrics.totalMatches, 1);
  assert.equal(metrics.totalAnalyzedWindowSec, 780);
  assert.equal(metrics.registeredPlayers, 1);

  // Delete cleans up DB + video file
  const deleted = deleteMatch(match.id, user.id);
  assert.equal(deleted, true);
  assert.equal(listMatches(user.id).length, 0);
  assert.equal(fs.existsSync(storedPath), false);
});
