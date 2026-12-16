export function formatTimeMMSS(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return "00:00";
  }
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  const pad = (val: number) => String(val).padStart(2, "0");
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function parseTimeToSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const parts = trimmed.split(":");
  if (parts.length !== 2 && parts.length !== 3) {
    return null;
  }

  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }

  if (parts.length === 2) {
    const [minutes, seconds] = nums;
    if (seconds >= 60) return null;
    return minutes * 60 + seconds;
  }

  const [hours, minutes, seconds] = nums;
  if (minutes >= 60 || seconds >= 60) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

export interface TimeWindowValidation {
  valid: boolean;
  error?: string;
}

export function validateTimeWindow(
  startSec: number,
  endSec: number,
  durationSec: number
): TimeWindowValidation {
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
    return { valid: false, error: "قيم التوقيت غير صالحة." };
  }
  if (startSec < 0) {
    return { valid: false, error: "وقت البداية لا يمكن أن يكون أقل من 00:00." };
  }
  if (endSec <= startSec) {
    return {
      valid: false,
      error: "وقت نهاية التحليل يجب أن يكون أكبر من وقت البداية.",
    };
  }
  if (durationSec > 0 && endSec > durationSec + 0.5) {
    return {
      valid: false,
      error: "وقت النهاية يتجاوز المدة الإجمالية للفيديو.",
    };
  }
  return { valid: true };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

/**
 * Computes color similarity distance (0 to ~441.6) to prevent team jersey confusion.
 */
export function calculateColorDistance(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return 255;
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}

/**
 * Returns an estimated kit separation confidence score (0-100) based on color distance.
 */
export function estimateKitSeparationScore(hexA: string, hexB: string): {
  score: number;
  level: "high" | "medium" | "low";
} {
  const dist = calculateColorDistance(hexA, hexB);
  const score = Math.min(99, Math.max(15, Math.round((dist / 441.67) * 100)));
  if (dist >= 140) return { score, level: "high" };
  if (dist >= 75) return { score, level: "medium" };
  return { score, level: "low" };
}
