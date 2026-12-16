import crypto from "node:crypto";
import { getDb } from "./db";
import {
  getAppAuthMode,
  getAppStorageMode,
  getVideoServiceUrl,
  isSupabaseConfigured,
} from "./env";
import { validateTimeWindow } from "./time";
import type {
  AnalysisJobRecord,
  AnalysisType,
  DashboardMetrics,
  JobStatus,
  MatchRecord,
  MatchWithJobs,
  PlayerRecord,
  SystemHealth,
  TargetScope,
  TeamSide,
} from "./types";
import { deleteStoredVideoFile, getUploadSession, resolveSafeVideoPath } from "./video-storage";

function rowToMatch(row: Record<string, unknown>): MatchRecord {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    title: String(row.title),
    competition: String(row.competition ?? ""),
    matchDate: row.match_date ? String(row.match_date) : null,
    notes: String(row.notes ?? ""),
    teamOneName: String(row.team_one_name),
    teamOneColor: String(row.team_one_color),
    teamOneSecondaryColor: String(row.team_one_secondary_color ?? "#ffffff"),
    teamTwoName: String(row.team_two_name),
    teamTwoColor: String(row.team_two_color),
    teamTwoSecondaryColor: String(row.team_two_secondary_color ?? "#111827"),
    selectedTeam: String(row.selected_team) as TeamSide,
    videoFilename: String(row.video_filename),
    videoMimeType: String(row.video_mime_type),
    videoFormat: String(row.video_format) as MatchRecord["videoFormat"],
    videoSizeBytes: Number(row.video_size_bytes),
    videoStoragePath: String(row.video_storage_path),
    videoDurationSec: Number(row.video_duration_sec),
    status: String(row.status) as MatchRecord["status"],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToJob(row: Record<string, unknown>): AnalysisJobRecord {
  return {
    id: String(row.id),
    matchId: String(row.match_id),
    ownerId: String(row.owner_id),
    selectedTeam: String(row.selected_team) as TeamSide,
    startTimeSec: Number(row.start_time_sec),
    endTimeSec: Number(row.end_time_sec),
    analysisType: String(row.analysis_type) as AnalysisType,
    targetScope: String(row.target_scope) as TargetScope,
    targetPlayerId: row.target_player_id ? String(row.target_player_id) : null,
    targetPlayerLabel: String(row.target_player_label ?? ""),
    status: String(row.status) as JobStatus,
    progress: Number(row.progress),
    stageNote: String(row.stage_note ?? ""),
    externalJobId: row.external_job_id ? String(row.external_job_id) : null,
    errorMessage: row.error_message ? String(row.error_message) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToPlayer(row: Record<string, unknown>): PlayerRecord {
  return {
    id: String(row.id),
    matchId: String(row.match_id),
    ownerId: String(row.owner_id),
    teamSide: String(row.team_side) as TeamSide,
    playerName: String(row.player_name),
    jerseyNumber: row.jersey_number !== null && row.jersey_number !== undefined ? Number(row.jersey_number) : null,
    position: String(row.position ?? "غير محدد"),
    trackerIds: JSON.parse(String(row.tracker_ids_json || "[]")) as number[],
    ocrConfidence:
      row.ocr_confidence !== null && row.ocr_confidence !== undefined
        ? Number(row.ocr_confidence)
        : null,
    verifiedByCoach: Boolean(row.verified_by_coach),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

async function registerJobWithFastApi(params: {
  matchId: string;
  videoStoragePath: string;
  videoDurationSec: number;
  startTimeSec: number;
  endTimeSec: number;
  selectedTeam: TeamSide;
  analysisType: AnalysisType;
  targetScope: TargetScope;
  targetPlayerLabel: string;
}): Promise<{ externalJobId: string | null; status: JobStatus; note: string }> {
  const baseUrl = getVideoServiceUrl();
  try {
    const absPath = resolveSafeVideoPath(params.videoStoragePath);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${baseUrl}/api/v1/jobs/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        match_id: params.matchId,
        video_path: absPath,
        video_duration_sec: params.videoDurationSec > 0 ? params.videoDurationSec : params.endTimeSec,
        start_time_sec: params.startTimeSec,
        end_time_sec: params.endTimeSec,
        selected_team: params.selectedTeam,
        analysis_type: params.analysisType,
        target_scope: params.targetScope,
        target_player_label: params.targetPlayerLabel,
      }),
    });
    clearTimeout(timeout);
    if (res.ok) {
      const data = (await res.json()) as {
        job_id: string;
        status: string;
        note: string;
      };
      return {
        externalJobId: data.job_id,
        status: "queued_stage1",
        note: data.note,
      };
    }
  } catch {
    // FastAPI service offline is non-fatal in Stage 1.
  }

  return {
    externalJobId: null,
    status: "queued_stage1",
    note: "تم حفظ نطاق التحليل في قاعدة البيانات المحلية (خدمة الرؤية الحاسوبية جاهزة للتشغيل في المرحلة 2).",
  };
}

export async function createMatchWithInitialJob(params: {
  ownerId: string;
  uploadId: string;
  title: string;
  competition?: string;
  matchDate?: string;
  notes?: string;
  teamOneName: string;
  teamOneColor: string;
  teamOneSecondaryColor?: string;
  teamTwoName: string;
  teamTwoColor: string;
  teamTwoSecondaryColor?: string;
  selectedTeam: TeamSide;
  videoDurationSec: number;
  startTimeSec: number;
  endTimeSec: number;
  analysisType: AnalysisType;
  targetScope: TargetScope;
  targetPlayerLabel?: string;
}): Promise<MatchWithJobs> {
  const upload = getUploadSession(params.uploadId, params.ownerId);
  if (upload.status !== "completed" || !upload.finalPath) {
    throw new Error("يجب إكمال رفع ملف الفيديو قبل حفظ المباراة.");
  }

  const timeCheck = validateTimeWindow(
    params.startTimeSec,
    params.endTimeSec,
    params.videoDurationSec
  );
  if (!timeCheck.valid) {
    throw new Error(timeCheck.error || "نطاق التوقيت غير صالح.");
  }

  if (!params.title.trim()) {
    throw new Error("اسم المباراة مطلوب.");
  }
  if (!params.teamOneName.trim() || !params.teamTwoName.trim()) {
    throw new Error("يجب إدخال اسم الفريق الأول والفريق الثاني.");
  }

  const db = getDb();
  const now = new Date().toISOString();
  const matchId = crypto.randomUUID();

  db.prepare(
    `INSERT INTO matches (
      id, owner_id, title, competition, match_date, notes,
      team_one_name, team_one_color, team_one_secondary_color,
      team_two_name, team_two_color, team_two_secondary_color,
      selected_team, video_filename, video_mime_type, video_format,
      video_size_bytes, video_storage_path, video_duration_sec, status,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?)`
  ).run(
    matchId,
    params.ownerId,
    params.title.trim(),
    (params.competition || "").trim(),
    params.matchDate?.trim() || null,
    (params.notes || "").trim(),
    params.teamOneName.trim(),
    params.teamOneColor,
    params.teamOneSecondaryColor || "#ffffff",
    params.teamTwoName.trim(),
    params.teamTwoColor,
    params.teamTwoSecondaryColor || "#111827",
    params.selectedTeam,
    upload.filename,
    upload.mimeType,
    upload.videoFormat,
    upload.totalSizeBytes,
    upload.finalPath,
    params.videoDurationSec,
    now,
    now
  );

  const jobId = crypto.randomUUID();
  const fastApiMeta = await registerJobWithFastApi({
    matchId,
    videoStoragePath: upload.finalPath,
    videoDurationSec: params.videoDurationSec,
    startTimeSec: params.startTimeSec,
    endTimeSec: params.endTimeSec,
    selectedTeam: params.selectedTeam,
    analysisType: params.analysisType,
    targetScope: params.targetScope,
    targetPlayerLabel: params.targetPlayerLabel || "",
  });

  db.prepare(
    `INSERT INTO analysis_jobs (
      id, match_id, owner_id, selected_team, start_time_sec, end_time_sec,
      analysis_type, target_scope, target_player_id, target_player_label,
      status, progress, stage_note, external_job_id, error_message, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, 0, ?, ?, NULL, ?, ?)`
  ).run(
    jobId,
    matchId,
    params.ownerId,
    params.selectedTeam,
    params.startTimeSec,
    params.endTimeSec,
    params.analysisType,
    params.targetScope,
    (params.targetPlayerLabel || "").trim(),
    fastApiMeta.status,
    fastApiMeta.note,
    fastApiMeta.externalJobId,
    now,
    now
  );

  const created = getMatchById(matchId, params.ownerId);
  if (!created) throw new Error("Failed to load created match.");
  return created;
}

export async function createAnalysisJobForMatch(params: {
  ownerId: string;
  matchId: string;
  selectedTeam: TeamSide;
  startTimeSec: number;
  endTimeSec: number;
  analysisType: AnalysisType;
  targetScope: TargetScope;
  targetPlayerId?: string | null;
  targetPlayerLabel?: string;
}): Promise<AnalysisJobRecord> {
  const match = getMatchById(params.matchId, params.ownerId);
  if (!match) {
    throw new Error("المباراة غير موجودة.");
  }

  const timeCheck = validateTimeWindow(
    params.startTimeSec,
    params.endTimeSec,
    match.videoDurationSec
  );
  if (!timeCheck.valid) {
    throw new Error(timeCheck.error || "نطاق التوقيت غير صالح.");
  }

  const fastApiMeta = await registerJobWithFastApi({
    matchId: match.id,
    videoStoragePath: match.videoStoragePath,
    videoDurationSec: match.videoDurationSec,
    startTimeSec: params.startTimeSec,
    endTimeSec: params.endTimeSec,
    selectedTeam: params.selectedTeam,
    analysisType: params.analysisType,
    targetScope: params.targetScope,
    targetPlayerLabel: params.targetPlayerLabel || "",
  });

  const db = getDb();
  const now = new Date().toISOString();
  const jobId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO analysis_jobs (
      id, match_id, owner_id, selected_team, start_time_sec, end_time_sec,
      analysis_type, target_scope, target_player_id, target_player_label,
      status, progress, stage_note, external_job_id, error_message, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, ?)`
  ).run(
    jobId,
    match.id,
    params.ownerId,
    params.selectedTeam,
    params.startTimeSec,
    params.endTimeSec,
    params.analysisType,
    params.targetScope,
    params.targetPlayerId || null,
    (params.targetPlayerLabel || "").trim(),
    fastApiMeta.status,
    fastApiMeta.note,
    fastApiMeta.externalJobId,
    now,
    now
  );

  const row = db.prepare("SELECT * FROM analysis_jobs WHERE id = ?").get(jobId);
  if (!row) throw new Error("Failed to create analysis job.");
  return rowToJob(row);
}

export function listMatches(ownerId: string): MatchWithJobs[] {
  const db = getDb();
  const matchRows = db
    .prepare("SELECT * FROM matches WHERE owner_id = ? ORDER BY created_at DESC")
    .all(ownerId);
  const jobRows = db
    .prepare("SELECT * FROM analysis_jobs WHERE owner_id = ? ORDER BY created_at DESC")
    .all(ownerId);
  const playerCountRows = db
    .prepare("SELECT match_id, COUNT(*) as cnt FROM players WHERE owner_id = ? GROUP BY match_id")
    .all(ownerId);

  const jobsByMatch = new Map<string, AnalysisJobRecord[]>();
  for (const row of jobRows) {
    const job = rowToJob(row);
    const list = jobsByMatch.get(job.matchId) || [];
    list.push(job);
    jobsByMatch.set(job.matchId, list);
  }

  const playersCountMap = new Map<string, number>();
  for (const row of playerCountRows) {
    playersCountMap.set(String(row.match_id), Number(row.cnt));
  }

  return matchRows.map((row) => {
    const match = rowToMatch(row);
    return {
      ...match,
      jobs: jobsByMatch.get(match.id) || [],
      playersCount: playersCountMap.get(match.id) || 0,
    };
  });
}

export function getMatchById(matchId: string, ownerId: string): MatchWithJobs | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM matches WHERE id = ? AND owner_id = ?")
    .get(matchId, ownerId);
  if (!row) return null;

  const jobRows = db
    .prepare(
      "SELECT * FROM analysis_jobs WHERE match_id = ? AND owner_id = ? ORDER BY created_at DESC"
    )
    .all(matchId, ownerId);
  const cntRow = db
    .prepare("SELECT COUNT(*) as cnt FROM players WHERE match_id = ? AND owner_id = ?")
    .get(matchId, ownerId);

  return {
    ...rowToMatch(row),
    jobs: jobRows.map(rowToJob),
    playersCount: Number(cntRow?.cnt ?? 0),
  };
}

export function deleteMatch(matchId: string, ownerId: string): boolean {
  const existing = getMatchById(matchId, ownerId);
  if (!existing) return false;
  const db = getDb();
  const res = db
    .prepare("DELETE FROM matches WHERE id = ? AND owner_id = ?")
    .run(matchId, ownerId);
  if (res.changes > 0) {
    deleteStoredVideoFile(existing.videoStoragePath);
    return true;
  }
  return false;
}

export function listPlayers(ownerId: string, matchId?: string): PlayerRecord[] {
  const db = getDb();
  const rows = matchId
    ? db
        .prepare(
          "SELECT * FROM players WHERE owner_id = ? AND match_id = ? ORDER BY team_side ASC, jersey_number ASC, player_name ASC"
        )
        .all(ownerId, matchId)
    : db
        .prepare("SELECT * FROM players WHERE owner_id = ? ORDER BY created_at DESC")
        .all(ownerId);
  return rows.map(rowToPlayer);
}

export function createOrUpdatePlayer(params: {
  id?: string;
  matchId: string;
  ownerId: string;
  teamSide: TeamSide;
  playerName: string;
  jerseyNumber: number | null;
  position: string;
}): PlayerRecord {
  const match = getMatchById(params.matchId, params.ownerId);
  if (!match) {
    throw new Error("المباراة غير موجودة.");
  }
  if (!params.playerName.trim()) {
    throw new Error("اسم اللاعب مطلوب.");
  }
  if (
    params.jerseyNumber !== null &&
    (!Number.isInteger(params.jerseyNumber) ||
      params.jerseyNumber < 0 ||
      params.jerseyNumber > 99)
  ) {
    throw new Error("رقم القميص يجب أن يكون بين 0 و 99.");
  }

  const db = getDb();
  const now = new Date().toISOString();

  if (params.id) {
    const existing = db
      .prepare("SELECT * FROM players WHERE id = ? AND owner_id = ?")
      .get(params.id, params.ownerId);
    if (!existing) throw new Error("اللاعب غير موجود.");

    db.prepare(
      `UPDATE players SET team_side = ?, player_name = ?, jersey_number = ?, position = ?, verified_by_coach = 1, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      params.teamSide,
      params.playerName.trim(),
      params.jerseyNumber,
      params.position.trim() || "غير محدد",
      now,
      params.id,
      params.ownerId
    );
    const updated = db.prepare("SELECT * FROM players WHERE id = ?").get(params.id);
    if (!updated) throw new Error("Failed to read updated player.");
    return rowToPlayer(updated);
  }

  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO players (
      id, match_id, owner_id, team_side, player_name, jersey_number,
      position, tracker_ids_json, ocr_confidence, verified_by_coach, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', NULL, 1, ?, ?)`
  ).run(
    id,
    params.matchId,
    params.ownerId,
    params.teamSide,
    params.playerName.trim(),
    params.jerseyNumber,
    params.position.trim() || "غير محدد",
    now,
    now
  );

  const created = db.prepare("SELECT * FROM players WHERE id = ?").get(id);
  if (!created) throw new Error("Failed to read created player.");
  return rowToPlayer(created);
}

export function deletePlayer(playerId: string, ownerId: string): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM players WHERE id = ? AND owner_id = ?")
    .run(playerId, ownerId);
  return res.changes > 0;
}

export function getDashboardMetrics(ownerId: string): DashboardMetrics {
  const db = getDb();
  const matchAgg = db
    .prepare(
      "SELECT COUNT(*) as totalMatches, COALESCE(SUM(video_size_bytes), 0) as totalBytes FROM matches WHERE owner_id = ?"
    )
    .get(ownerId);

  const jobAgg = db
    .prepare(
      `SELECT
        COUNT(*) as totalJobs,
        COALESCE(SUM(end_time_sec - start_time_sec), 0) as totalWindowSec,
        COALESCE(SUM(CASE WHEN status IN ('queued_stage1', 'queued_worker', 'processing') THEN 1 ELSE 0 END), 0) as queuedJobs,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) as completedJobs
       FROM analysis_jobs WHERE owner_id = ?`
    )
    .get(ownerId);

  const playerAgg = db
    .prepare("SELECT COUNT(*) as totalPlayers FROM players WHERE owner_id = ?")
    .get(ownerId);

  return {
    totalMatches: Number(matchAgg?.totalMatches ?? 0),
    totalVideosBytes: Number(matchAgg?.totalBytes ?? 0),
    totalAnalyzedWindowSec: Number(jobAgg?.totalWindowSec ?? 0),
    totalJobs: Number(jobAgg?.totalJobs ?? 0),
    queuedJobs: Number(jobAgg?.queuedJobs ?? 0),
    completedJobs: Number(jobAgg?.completedJobs ?? 0),
    registeredPlayers: Number(playerAgg?.totalPlayers ?? 0),
  };
}

export async function getSystemHealth(): Promise<SystemHealth> {
  const videoServiceUrl = getVideoServiceUrl();
  let videoServiceOnline = false;
  let videoServiceCapabilities: SystemHealth["videoServiceCapabilities"] = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${videoServiceUrl}/health`, {
      cache: "no-store",
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        stage: string;
        ffmpeg_available: boolean;
        opencv_available: boolean;
        yolo_available: boolean;
        easyocr_available: boolean;
      };
      videoServiceOnline = true;
      videoServiceCapabilities = {
        stage: data.stage,
        ffmpegAvailable: Boolean(data.ffmpeg_available),
        opencvAvailable: Boolean(data.opencv_available),
        yoloAvailable: Boolean(data.yolo_available),
        easyocrAvailable: Boolean(data.easyocr_available),
      };
    }
  } catch {
    videoServiceOnline = false;
  }

  return {
    storageMode: getAppStorageMode(),
    authMode: getAppAuthMode(),
    supabaseConfigured: isSupabaseConfigured(),
    videoServiceUrl,
    videoServiceOnline,
    videoServiceCapabilities,
  };
}
