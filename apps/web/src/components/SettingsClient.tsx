"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Globe, Server, Shield, User } from "lucide-react";
import type { Locale, SystemHealth, UserProfile } from "@/lib/types";

export function SettingsClient({
  user,
  health,
}: {
  user: UserProfile;
  health: SystemHealth;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(user.fullName);
  const [clubName, setClubName] = useState(user.clubName);
  const [preferredLocale, setPreferredLocale] = useState<Locale>(user.preferredLocale);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, clubName, preferredLocale }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "تعذر حفظ الإعدادات.");
        return;
      }
      setMessage("تم حفظ إعدادات الحساب واللغة بنجاح.");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Profile & Language Settings */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-6 space-y-5"
      >
        <div className="flex items-center gap-2.5">
          <User className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-extrabold text-white">إعدادات الحساب والملف الشخصي</h2>
        </div>

        {message && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              البريد الإلكتروني
            </label>
            <input
              type="email"
              value={user.email}
              disabled
              className="w-full rounded-xl border border-slate-800 bg-obsidian-950/60 px-3.5 py-2.5 text-sm text-slate-400"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              اسم المدرب / المحلل
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              النادي / الأكاديمية
            </label>
            <input
              type="text"
              value={clubName}
              onChange={(e) => setClubName(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5 flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-emerald-400" />
              <span>لغة الواجهة</span>
            </label>
            <select
              value={preferredLocale}
              onChange={(e) => setPreferredLocale(e.target.value as Locale)}
              className="w-full rounded-xl border border-slate-700 bg-obsidian-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
            >
              <option value="ar">العربية (RTL - الافتراضية)</option>
              <option value="fr">Français (جاهز للتفعيل)</option>
              <option value="en">English (جاهز للتفعيل)</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold px-6 py-2.5 text-sm transition-colors"
        >
          {saving ? "جارٍ الحفظ..." : "حفظ التغييرات"}
        </button>
      </form>

      {/* System Diagnostics */}
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Server className="h-5 w-5 text-emerald-400" />
          <h2 className="text-base font-extrabold text-white">حالة البيئة والربط التقني</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 space-y-2">
            <p className="font-bold text-slate-200 flex items-center gap-1.5">
              <Shield className="h-4 w-4 text-emerald-400" />
              <span>قاعدة البيانات والمصادقة</span>
            </p>
            <p className="text-slate-400">
              وضع التخزين الحالي:{" "}
              <strong className="text-emerald-300">
                {health.storageMode === "supabase" ? "Supabase Postgres" : "SQLite محلي (node:sqlite)"}
              </strong>
            </p>
            <p className="text-slate-400">
              وضع المصادقة:{" "}
              <strong className="text-emerald-300">
                {health.authMode === "supabase" ? "Supabase Auth" : "جلسات محلية موقعة"}
              </strong>
            </p>
            <p className="text-slate-400">
              مفاتيح Supabase في البيئة:{" "}
              <strong className={health.supabaseConfigured ? "text-emerald-300" : "text-amber-300"}>
                {health.supabaseConfigured ? "مضبوطة" : "غير مضبوطة بعد (الوضع المحلي يعمل مجاناً)"}
              </strong>
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-4 space-y-2">
            <p className="font-bold text-slate-200">خدمة الفيديو (FastAPI Python)</p>
            <p className="text-slate-400 font-mono">{health.videoServiceUrl}</p>
            <p className="text-slate-400">
              الحالة:{" "}
              <strong className={health.videoServiceOnline ? "text-emerald-300" : "text-amber-300"}>
                {health.videoServiceOnline ? "متصل ويعمل" : "غير مشغّل حالياً"}
              </strong>
            </p>
            {health.videoServiceCapabilities && (
              <p className="text-slate-400">
                OpenCV: {health.videoServiceCapabilities.opencvAvailable ? "نعم" : "المرحلة 2"} · YOLO:{" "}
                {health.videoServiceCapabilities.yoloAvailable ? "نعم" : "المرحلة 2"} · OCR:{" "}
                {health.videoServiceCapabilities.easyocrAvailable ? "نعم" : "المرحلة 3"}
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
