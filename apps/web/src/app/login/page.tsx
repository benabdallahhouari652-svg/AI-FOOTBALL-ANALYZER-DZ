"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, ArrowLeft, Lock, Mail, ShieldCheck, User } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [clubName, setClubName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, fullName, clubName }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "تعذرت المصادقة.");
        return;
      }
      router.push("/");
      router.refresh();
    } catch {
      setError("حدث خطأ في الاتصال بالخادم.");
    } finally {
      setLoading(false);
    }
  }

  async function handleLocalWorkspace() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/local-workspace", { method: "POST" });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error || "تعذر الدخول إلى مساحة العمل المحلية.");
        return;
      }
      router.push("/");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-obsidian-950 pitch-grid-bg">
      <div className="w-full max-w-md rounded-2xl border border-emerald-500/20 bg-obsidian-900/95 p-7 shadow-2xl shadow-black/60 backdrop-blur">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-white">AI FOOTBALL ANALYZER DZ</h1>
            <p className="text-xs text-emerald-400">منصة التحليل الفني والتكتيكي بالذكاء الاصطناعي</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl bg-obsidian-950 p-1 mb-6 border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-bold transition-colors ${
              mode === "login"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            تسجيل الدخول
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`rounded-lg py-2 text-sm font-bold transition-colors ${
              mode === "register"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            حساب جديد
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  الاسم الكامل للمدرب / المحلل
                </label>
                <div className="relative">
                  <User className="h-4 w-4 text-slate-500 absolute top-3 start-3.5" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثال: كريم بن علي"
                    className="w-full rounded-xl border border-slate-700 bg-obsidian-950 py-2.5 ps-10 pe-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  النادي / الأكاديمية (اختياري)
                </label>
                <input
                  type="text"
                  value={clubName}
                  onChange={(e) => setClubName(e.target.value)}
                  placeholder="مثال: أكاديمية الجزائر"
                  className="w-full rounded-xl border border-slate-700 bg-obsidian-950 py-2.5 px-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              البريد الإلكتروني
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-slate-500 absolute top-3 start-3.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="coach@club.dz"
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 py-2.5 ps-10 pe-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">
              كلمة المرور
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-500 absolute top-3 start-3.5" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full rounded-xl border border-slate-700 bg-obsidian-950 py-2.5 ps-10 pe-3 text-sm text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 font-extrabold py-2.5 text-sm transition-colors"
          >
            {loading
              ? "جارٍ المعالجة..."
              : mode === "login"
              ? "دخول إلى المنصة"
              : "إنشاء الحساب والمتابعة"}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-800 space-y-3">
          <button
            type="button"
            onClick={handleLocalWorkspace}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 font-bold py-2.5 text-sm transition-colors"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>متابعة بحساب المدرب المحلي الافتراضي</span>
            <ArrowLeft className="h-4 w-4" />
          </button>
          <p className="text-[11px] text-slate-400 text-center leading-relaxed">
            بياناتك وفيديوهاتك محفوظة محلياً بأمان، مع جاهزية كاملة للربط مع Supabase Auth عند التفعيل.
          </p>
        </div>
      </div>
    </div>
  );
}
