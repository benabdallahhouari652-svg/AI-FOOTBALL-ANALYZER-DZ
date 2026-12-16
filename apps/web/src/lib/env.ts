import fs from "node:fs";
import path from "node:path";

/**
 * Resolves the workspace root reliably whether executed from repo root or apps/web.
 */
export function getProjectRoot(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "apps", "web"))) {
    return cwd;
  }
  const parentTwo = path.resolve(cwd, "..", "..");
  if (fs.existsSync(path.join(parentTwo, "apps", "web"))) {
    return parentTwo;
  }
  return cwd;
}

export function getDataDir(): string {
  const configured = process.env.LOCAL_DATA_DIR;
  const target = configured
    ? path.isAbsolute(configured)
      ? configured
      : path.resolve(process.cwd(), configured)
    : path.join(getProjectRoot(), "data");
  fs.mkdirSync(target, { recursive: true });
  return target;
}

export function getStorageDir(): string {
  const configured = process.env.LOCAL_STORAGE_DIR;
  const target = configured
    ? path.isAbsolute(configured)
      ? configured
      : path.resolve(process.cwd(), configured)
    : path.join(getProjectRoot(), "storage");
  fs.mkdirSync(path.join(target, "chunks"), { recursive: true });
  fs.mkdirSync(path.join(target, "videos"), { recursive: true });
  return target;
}

export function getMaxVideoSizeBytes(): number {
  const mb = Number(process.env.MAX_VIDEO_SIZE_MB || "2048");
  return (Number.isFinite(mb) && mb > 0 ? mb : 2048) * 1024 * 1024;
}

export function getUploadChunkSizeBytes(): number {
  const mb = Number(process.env.UPLOAD_CHUNK_SIZE_MB || "5");
  return (Number.isFinite(mb) && mb > 0 ? mb : 5) * 1024 * 1024;
}

export function getVideoServiceUrl(): string {
  return (process.env.VIDEO_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

export function getAppStorageMode(): "local" | "supabase" {
  if (process.env.APP_STORAGE_MODE === "supabase" && isSupabaseConfigured()) {
    return "supabase";
  }
  return "local";
}

export function getAppAuthMode(): "local" | "supabase" {
  if (process.env.APP_AUTH_MODE === "supabase" && isSupabaseConfigured()) {
    return "supabase";
  }
  return "local";
}
