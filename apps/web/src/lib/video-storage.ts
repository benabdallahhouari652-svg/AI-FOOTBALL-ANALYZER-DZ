import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDb } from "./db";
import { getMaxVideoSizeBytes, getStorageDir, getUploadChunkSizeBytes } from "./env";
import type { UploadSessionRecord, VideoFormat } from "./types";

const EXTENSION_FORMAT_MAP: Record<string, VideoFormat> = {
  ".mp4": "MP4",
  ".mov": "MOV",
  ".avi": "AVI",
};

const FORMAT_MIME_MAP: Record<VideoFormat, string> = {
  MP4: "video/mp4",
  MOV: "video/quicktime",
  AVI: "video/x-msvideo",
};

export function detectVideoFormat(filename: string): VideoFormat | null {
  const ext = path.extname(filename.trim()).toLowerCase();
  return EXTENSION_FORMAT_MAP[ext] ?? null;
}

export function resolveVideoMimeType(format: VideoFormat, providedMime?: string): string {
  if (providedMime && providedMime.startsWith("video/")) {
    return providedMime;
  }
  return FORMAT_MIME_MAP[format];
}

function sanitizeSafeId(raw: string): string {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(raw)) {
    throw new Error("معرف الرفع غير صالح.");
  }
  return raw;
}

function rowToUploadSession(row: Record<string, unknown>): UploadSessionRecord {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    filename: String(row.filename),
    mimeType: String(row.mime_type),
    videoFormat: String(row.video_format) as VideoFormat,
    totalSizeBytes: Number(row.total_size_bytes),
    chunkSizeBytes: Number(row.chunk_size_bytes),
    totalChunks: Number(row.total_chunks),
    receivedChunks: JSON.parse(String(row.received_chunks_json || "[]")) as number[],
    status: String(row.status) as "active" | "completed" | "failed",
    finalPath: row.final_path ? String(row.final_path) : null,
    createdAt: String(row.created_at),
  };
}

export function initUploadSession(params: {
  ownerId: string;
  filename: string;
  mimeType: string;
  totalSizeBytes: number;
  chunkSizeBytes?: number;
}): UploadSessionRecord {
  const videoFormat = detectVideoFormat(params.filename);
  if (!videoFormat) {
    throw new Error("صيغة الفيديو غير مدعومة. الصيغ المسموحة: MP4, MOV, AVI.");
  }

  const maxBytes = getMaxVideoSizeBytes();
  if (!Number.isFinite(params.totalSizeBytes) || params.totalSizeBytes <= 0) {
    throw new Error("حجم ملف الفيديو غير صالح.");
  }
  if (params.totalSizeBytes > maxBytes) {
    throw new Error(
      `حجم الملف يتجاوز الحد المسموح (${Math.round(maxBytes / (1024 * 1024))} MB).`
    );
  }

  const chunkSizeBytes = Math.min(
    Math.max(params.chunkSizeBytes || getUploadChunkSizeBytes(), 256 * 1024),
    20 * 1024 * 1024
  );
  const totalChunks = Math.ceil(params.totalSizeBytes / chunkSizeBytes);
  const id = crypto.randomUUID();
  const safeName = path.basename(params.filename).replace(/[^\w.\-()\u0600-\u06FF ]+/g, "_");
  const mimeType = resolveVideoMimeType(videoFormat, params.mimeType);
  const createdAt = new Date().toISOString();

  const chunkDir = path.join(getStorageDir(), "chunks", id);
  fs.mkdirSync(chunkDir, { recursive: true });

  const db = getDb();
  db.prepare(
    `INSERT INTO upload_sessions (id, owner_id, filename, mime_type, video_format, total_size_bytes, chunk_size_bytes, total_chunks, received_chunks_json, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', 'active', ?)`
  ).run(
    id,
    params.ownerId,
    safeName,
    mimeType,
    videoFormat,
    params.totalSizeBytes,
    chunkSizeBytes,
    totalChunks,
    createdAt
  );

  const row = db.prepare("SELECT * FROM upload_sessions WHERE id = ?").get(id);
  if (!row) throw new Error("Failed to initialize upload session.");
  return rowToUploadSession(row);
}

export function getUploadSession(uploadId: string, ownerId: string): UploadSessionRecord {
  const safeId = sanitizeSafeId(uploadId);
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM upload_sessions WHERE id = ? AND owner_id = ?")
    .get(safeId, ownerId);
  if (!row) {
    throw new Error("جلسة الرفع غير موجودة.");
  }
  return rowToUploadSession(row);
}

export function saveUploadChunk(params: {
  uploadId: string;
  ownerId: string;
  chunkIndex: number;
  data: Buffer;
}): UploadSessionRecord {
  const session = getUploadSession(params.uploadId, params.ownerId);
  if (session.status !== "active") {
    throw new Error("جلسة الرفع لم تعد نشطة.");
  }
  if (
    !Number.isInteger(params.chunkIndex) ||
    params.chunkIndex < 0 ||
    params.chunkIndex >= session.totalChunks
  ) {
    throw new Error("رقم الجزء (Chunk Index) خارج النطاق.");
  }
  if (params.data.length === 0 || params.data.length > session.chunkSizeBytes + 1024) {
    throw new Error("حجم الجزء المرسل غير مطابق للجلسة.");
  }

  const chunkPath = path.join(
    getStorageDir(),
    "chunks",
    session.id,
    `${String(params.chunkIndex).padStart(6, "0")}.part`
  );
  fs.writeFileSync(chunkPath, params.data);

  const receivedSet = new Set(session.receivedChunks);
  receivedSet.add(params.chunkIndex);
  const sortedChunks = Array.from(receivedSet).sort((a, b) => a - b);

  const db = getDb();
  db.prepare("UPDATE upload_sessions SET received_chunks_json = ? WHERE id = ?").run(
    JSON.stringify(sortedChunks),
    session.id
  );

  return getUploadSession(session.id, params.ownerId);
}

function appendFileStream(srcPath: string, destStream: fs.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    const reader = fs.createReadStream(srcPath);
    reader.on("error", reject);
    reader.on("end", resolve);
    reader.pipe(destStream, { end: false });
  });
}

export async function finalizeUploadSession(
  uploadId: string,
  ownerId: string
): Promise<UploadSessionRecord> {
  const session = getUploadSession(uploadId, ownerId);
  if (session.status === "completed" && session.finalPath) {
    return session;
  }

  if (session.receivedChunks.length !== session.totalChunks) {
    throw new Error(
      `الرفع غير مكتمل (${session.receivedChunks.length}/${session.totalChunks} أجزاء).`
    );
  }

  const chunkDir = path.join(getStorageDir(), "chunks", session.id);
  const ext = `.${session.videoFormat.toLowerCase()}`;
  const finalFilename = `${session.id}${ext}`;
  const relativeStoragePath = path.join("videos", finalFilename);
  const finalAbsolutePath = path.join(getStorageDir(), relativeStoragePath);

  const writeStream = fs.createWriteStream(finalAbsolutePath);
  try {
    for (let i = 0; i < session.totalChunks; i += 1) {
      const partPath = path.join(chunkDir, `${String(i).padStart(6, "0")}.part`);
      if (!fs.existsSync(partPath)) {
        throw new Error(`الجزء رقم ${i} مفقود على القرص.`);
      }
      await appendFileStream(partPath, writeStream);
    }
    await new Promise<void>((resolve, reject) => {
      writeStream.end(() => resolve());
      writeStream.on("error", reject);
    });
  } catch (err) {
    writeStream.destroy();
    if (fs.existsSync(finalAbsolutePath)) {
      fs.rmSync(finalAbsolutePath, { force: true });
    }
    throw err;
  }

  const stats = fs.statSync(finalAbsolutePath);
  if (stats.size !== session.totalSizeBytes) {
    fs.rmSync(finalAbsolutePath, { force: true });
    throw new Error(
      `عدم تطابق حجم الملف المجمّع (${stats.size} مقابل ${session.totalSizeBytes} بايت).`
    );
  }

  fs.rmSync(chunkDir, { recursive: true, force: true });

  const db = getDb();
  db.prepare(
    "UPDATE upload_sessions SET status = 'completed', final_path = ? WHERE id = ?"
  ).run(relativeStoragePath, session.id);

  return getUploadSession(session.id, ownerId);
}

export function resolveSafeVideoPath(relativeStoragePath: string): string {
  const storageRoot = path.resolve(getStorageDir());
  const resolved = path.resolve(storageRoot, relativeStoragePath);
  if (!resolved.startsWith(storageRoot + path.sep)) {
    throw new Error("مسار الفيديو غير مصرح به.");
  }
  return resolved;
}

export function deleteStoredVideoFile(relativeStoragePath: string): void {
  try {
    const absPath = resolveSafeVideoPath(relativeStoragePath);
    if (fs.existsSync(absPath)) {
      fs.rmSync(absPath, { force: true });
    }
  } catch {
    // Ignore invalid/missing paths during cleanup.
  }
}
