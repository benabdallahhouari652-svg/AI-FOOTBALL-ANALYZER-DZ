import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { cookies } from "next/headers";
import { getDb } from "./db";
import { getAppAuthMode, getDataDir } from "./env";
import { createSupabaseServerClient } from "./supabase/server";
import type { Locale, UserProfile } from "./types";

export const SESSION_COOKIE_NAME = "dz_session";
export const LOGGED_OUT_COOKIE_NAME = "dz_logged_out";
const DEFAULT_LOCAL_COACH_EMAIL = "coach@analyzer.dz";

function getSessionSecret(): string {
  if (process.env.AUTH_SESSION_SECRET && process.env.AUTH_SESSION_SECRET.length >= 16) {
    return process.env.AUTH_SESSION_SECRET;
  }
  const secretFile = path.join(getDataDir(), ".session-secret");
  if (fs.existsSync(secretFile)) {
    return fs.readFileSync(secretFile, "utf8").trim();
  }
  const generated = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(secretFile, generated, { encoding: "utf8", mode: 0o600 });
  return generated;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function signSessionToken(userId: string): string {
  const issuedAt = Date.now();
  const payload = `${userId}.${issuedAt}`;
  const sig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(payload)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, issuedAt, sigHex] = parts;
  if (!userId || !issuedAt || !/^[0-9a-f]{64}$/i.test(sigHex)) return null;
  const expected = crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${userId}.${issuedAt}`)
    .digest("hex");
  const sigBuf = Buffer.from(sigHex, "hex");
  const expBuf = Buffer.from(expected, "hex");
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return userId;
}

function rowToUserProfile(row: Record<string, unknown>): UserProfile {
  const locale = row.preferred_locale;
  const validLocale: Locale =
    locale === "fr" || locale === "en" || locale === "ar" ? locale : "ar";
  return {
    id: String(row.id),
    email: String(row.email),
    fullName: String(row.full_name),
    clubName: String(row.club_name ?? ""),
    preferredLocale: validLocale,
    authMode: "local",
    createdAt: String(row.created_at),
  };
}

export function ensureDefaultLocalCoach(): UserProfile {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(DEFAULT_LOCAL_COACH_EMAIL);
  if (existing) {
    return rowToUserProfile(existing);
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const randomInitialPass = crypto.randomBytes(16).toString("hex");
  db.prepare(
    `INSERT INTO users (id, email, password_hash, full_name, club_name, preferred_locale, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    DEFAULT_LOCAL_COACH_EMAIL,
    hashPassword(randomInitialPass),
    "المدرب المحلي",
    "نادي التحليل الرياضي DZ",
    "ar",
    now,
    now
  );
  const created = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!created) {
    throw new Error("Failed to create default local coach record.");
  }
  return rowToUserProfile(created);
}

export async function getCurrentUser(): Promise<UserProfile | null> {
  if (getAppAuthMode() === "supabase") {
    try {
      const supabase = await createSupabaseServerClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return null;
      const meta = user.user_metadata ?? {};
      const locale: Locale =
        meta.preferred_locale === "fr" || meta.preferred_locale === "en"
          ? meta.preferred_locale
          : "ar";
      return {
        id: user.id,
        email: user.email || "",
        fullName: String(meta.full_name || "المدرب"),
        clubName: String(meta.club_name || ""),
        preferredLocale: locale,
        authMode: "supabase",
        createdAt: user.created_at,
      };
    } catch {
      return null;
    }
  }

  const cookieStore = await cookies();
  const sessionToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (sessionToken) {
    const userId = verifySessionToken(sessionToken);
    if (userId) {
      const db = getDb();
      const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
      if (row) return rowToUserProfile(row);
    }
  }

  const loggedOut = cookieStore.get(LOGGED_OUT_COOKIE_NAME)?.value;
  if (loggedOut === "1") {
    return null;
  }

  return ensureDefaultLocalCoach();
}

export function registerLocalUser(params: {
  email: string;
  password: string;
  fullName: string;
  clubName?: string;
}): UserProfile {
  const db = getDb();
  const cleanEmail = params.email.trim().toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(cleanEmail);
  if (existing) {
    throw new Error("البريد الإلكتروني مسجل مسبقاً.");
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO users (id, email, password_hash, full_name, club_name, preferred_locale, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'ar', ?, ?)`
  ).run(
    id,
    cleanEmail,
    hashPassword(params.password),
    params.fullName.trim(),
    (params.clubName || "").trim(),
    now,
    now
  );

  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
  if (!row) throw new Error("Failed to load created user.");
  return rowToUserProfile(row);
}

export function authenticateLocalUser(email: string, password: string): UserProfile | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(email.trim().toLowerCase());
  if (!row) return null;
  if (!verifyPassword(password, String(row.password_hash))) {
    return null;
  }
  return rowToUserProfile(row);
}

export function updateLocalUserProfile(
  userId: string,
  updates: { fullName?: string; clubName?: string; preferredLocale?: Locale }
): UserProfile {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  if (!existing) {
    throw new Error("المستخدم غير موجود.");
  }
  const now = new Date().toISOString();
  const fullName =
    updates.fullName !== undefined ? updates.fullName.trim() : String(existing.full_name);
  const clubName =
    updates.clubName !== undefined ? updates.clubName.trim() : String(existing.club_name);
  const preferredLocale = updates.preferredLocale ?? String(existing.preferred_locale);

  db.prepare(
    `UPDATE users SET full_name = ?, club_name = ?, preferred_locale = ?, updated_at = ? WHERE id = ?`
  ).run(fullName, clubName, preferredLocale, now, userId);

  const updated = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  if (!updated) throw new Error("Failed to read updated profile.");
  return rowToUserProfile(updated);
}
