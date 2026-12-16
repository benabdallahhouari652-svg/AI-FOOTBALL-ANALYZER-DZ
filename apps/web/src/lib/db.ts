import path from "node:path";
import { createRequire } from "node:module";
import { getDataDir } from "./env";

interface SqliteStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Array<Record<string, unknown>>;
}

function ensureColumns(db: SqliteDatabase, table: string, columns: Record<string, string>): void {
  const existing = new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  for (const [name, definition] of Object.entries(columns)) {
    if (!existing.has(name)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
    }
  }
}

export interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

const globalForDb = globalThis as unknown as {
  __dzSqliteDb?: SqliteDatabase;
};

function openSqliteDatabase(): SqliteDatabase {
  const require = createRequire(import.meta.url);
  const sqliteMod = require("node:sqlite") as {
    DatabaseSync: new (path: string) => SqliteDatabase;
  };
  const dbPath = path.join(getDataDir(), "analyzer.db");
  const db = new sqliteMod.DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  initializeSchema(db);
  return db;
}

function initializeSchema(db: SqliteDatabase): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      club_name TEXT NOT NULL DEFAULT '',
      preferred_locale TEXT NOT NULL DEFAULT 'ar',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS upload_sessions (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      video_format TEXT NOT NULL,
      total_size_bytes INTEGER NOT NULL,
      chunk_size_bytes INTEGER NOT NULL,
      total_chunks INTEGER NOT NULL,
      received_chunks_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active',
      final_path TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      title TEXT NOT NULL,
      competition TEXT NOT NULL DEFAULT '',
      match_date TEXT,
      notes TEXT NOT NULL DEFAULT '',
      team_one_name TEXT NOT NULL,
      team_one_color TEXT NOT NULL,
      team_one_secondary_color TEXT NOT NULL DEFAULT '#ffffff',
      team_two_name TEXT NOT NULL,
      team_two_color TEXT NOT NULL,
      team_two_secondary_color TEXT NOT NULL DEFAULT '#111827',
      selected_team TEXT NOT NULL,
      video_filename TEXT NOT NULL,
      video_mime_type TEXT NOT NULL,
      video_format TEXT NOT NULL,
      video_size_bytes INTEGER NOT NULL,
      video_storage_path TEXT NOT NULL,
      video_duration_sec REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'uploaded',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      team_side TEXT NOT NULL,
      player_name TEXT NOT NULL,
      jersey_number INTEGER,
      position TEXT NOT NULL DEFAULT 'غير محدد',
      tracker_ids_json TEXT NOT NULL DEFAULT '[]',
      ocr_confidence REAL,
      verified_by_coach INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analysis_jobs (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      selected_team TEXT NOT NULL,
      start_time_sec REAL NOT NULL,
      end_time_sec REAL NOT NULL,
      analysis_type TEXT NOT NULL,
      target_scope TEXT NOT NULL DEFAULT 'all_players',
      target_player_id TEXT,
      target_player_label TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued_stage1',
      progress INTEGER NOT NULL DEFAULT 0,
      stage_note TEXT NOT NULL DEFAULT '',
      external_job_id TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (target_player_id) REFERENCES players(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tracking_results (
      job_id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      tracker_engine TEXT NOT NULL,
      model_name TEXT NOT NULL,
      sample_fps REAL NOT NULL,
      video_resolution_json TEXT NOT NULL,
      frames_processed INTEGER NOT NULL DEFAULT 0,
      total_player_tracks INTEGER NOT NULL DEFAULT 0,
      team_one_tracks INTEGER NOT NULL DEFAULT 0,
      team_two_tracks INTEGER NOT NULL DEFAULT 0,
      uncertain_tracks INTEGER NOT NULL DEFAULT 0,
      ball_detections_count INTEGER NOT NULL DEFAULT 0,
      ball_detection_rate REAL NOT NULL DEFAULT 0,
      keyframes_json TEXT NOT NULL DEFAULT '[]',
      tracks_json TEXT NOT NULL DEFAULT '[]',
      ball_points_json TEXT NOT NULL DEFAULT '[]',
      calibration_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS analysis_reports (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      job_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      report_type TEXT NOT NULL,
      target_player_id TEXT,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (job_id) REFERENCES analysis_jobs(id) ON DELETE CASCADE,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  // Stage 3 columns (added to databases created before Stage 3)
  ensureColumns(db, "tracking_results", {
    ocr_engine: "TEXT",
    uncertain_cases_json: "TEXT NOT NULL DEFAULT '[]'",
  });

  // Stage 6 (visual analysis): per-frame snapshots for overlay rendering
  ensureColumns(db, "tracking_results", {
    frame_snapshots_json: "TEXT NOT NULL DEFAULT '[]'",
  });
}

export function getDb(): SqliteDatabase {
  if (!globalForDb.__dzSqliteDb) {
    globalForDb.__dzSqliteDb = openSqliteDatabase();
  }
  return globalForDb.__dzSqliteDb;
}

export function closeDb(): void {
  if (globalForDb.__dzSqliteDb) {
    globalForDb.__dzSqliteDb.close();
    globalForDb.__dzSqliteDb = undefined;
  }
}
