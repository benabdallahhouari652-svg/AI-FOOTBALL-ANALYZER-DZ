"use client";

import React, { useState } from "react";
import { Loader2, Send, Sparkles, Quote } from "lucide-react";
import type { AssistantResponse } from "@/lib/types";

interface AssistantPanelProps {
  matchId: string;
  jobId: string;
  windowLabel: string;
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  response?: AssistantResponse;
}

const STARTERS = [
  "ما أهم ملاحظات التقرير؟",
  "ما نسبة القرب من الكرة للفريق المختار؟",
  "كم لاعباً تم تصنيفهم؟ ومن أقربهم للكرة؟",
  "ما قراءات أرقام القمصان ودرجات ثقتها؟",
  "ما التوصيات المستندة إلى البيانات؟",
];

/**
 * Stage 5: grounded assistant chat. Every answer cites the documented
 * evidence (timestamps / frames) it was built from.
 */
export function AssistantPanel({ matchId, jobId, windowLabel }: AssistantPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setError(null);
    setInput("");
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setBusy(true);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId, jobId, question: q }),
      });
      const data = (await res.json()) as { answer?: string; error?: string } & AssistantResponse;
      if (!res.ok || !data.answer) {
        setError(data.error || "تعذر معالجة السؤال.");
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: data.answer,
          response: {
            answer: data.answer,
            citations: data.citations || [],
            source: data.source || "local",
            insufficientData: data.insufficientData,
          },
        },
      ]);
    } catch {
      setError("تعذر الاتصال بخادم التطبيق.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-emerald-500/25 bg-obsidian-900/95 p-5 sm:p-6 space-y-4 no-print">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
          <Sparkles className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-base sm:text-lg font-extrabold text-white">
            المساعد الذكي المربوط بنتائج التحليل الموثقة
          </h3>
          <p className="text-xs text-slate-400">
            النطاق: <span className="font-mono text-emerald-300">{windowLabel}</span> — أجاب حصراً من
            معالجة هذا النطاق، ويستشهد بالتوقيتات والأدلة. عند غياب البيانات يقول «غير متاح» بدل
            التخمين.
          </p>
        </div>
      </div>

      {/* Messages */}
      <div className="space-y-3 max-h-[26rem] overflow-y-auto rounded-xl border border-slate-800 bg-obsidian-950/70 p-4">
        {messages.length === 0 && (
          <div className="space-y-2">
            <p className="text-xs text-slate-400">اسأل عن نتائج هذه المباراة، مثلاً:</p>
            <div className="flex flex-wrap gap-2">
              {STARTERS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => ask(s)}
                  className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-200 px-3 py-1.5 text-[11px] font-bold"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div
            key={i}
            className={`flex ${m.role === "user" ? "justify-start" : "justify-end"}`}
          >
            <div
              className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-6 whitespace-pre-line ${
                m.role === "user"
                  ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-100"
                  : "bg-obsidian-900 border border-slate-700 text-slate-200"
              }`}
            >
              {m.text}
              {m.response && m.response.citations.length > 0 && (
                <div className="mt-2 pt-2 border-t border-slate-700/70 space-y-1">
                  <p className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Quote className="h-3 w-3" />
                    الأدلة:
                  </p>
                  {m.response.citations.map((c, ci) => (
                    <p key={ci} className="text-[10px] font-mono text-emerald-300">
                      {typeof c.t === "number" ? `[${Math.floor(c.t / 60)}:${String(Math.floor(c.t % 60)).padStart(2, "0")}] ` : ""}
                      {c.label}
                    </p>
                  ))}
                </div>
              )}
              {m.response && (
                <p className="mt-2 text-[10px] text-slate-500">
                  المصدر:{" "}
                  {m.response.source === "llm"
                    ? "نموذج لغوي مقيَّد بسياق المخرجات"
                    : "محرك محلي من المخرجات الموثقة"}
                  {m.response.insufficientData ? " · بيانات غير كافية للإجابة الكاملة" : ""}
                </p>
              )}
            </div>
          </div>
        ))}

        {busy && (
          <div className="flex justify-end">
            <div className="rounded-xl bg-obsidian-900 border border-slate-700 px-3.5 py-2.5 text-xs text-slate-400 flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>يبحث في نتائج التحليل الموثقة…</span>
            </div>
          </div>
        )}
      </div>

      {error && <p className="text-xs text-rose-400">{error}</p>}

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="اكتب سؤالك عن تحليل هذه المباراة…"
          className="flex-1 rounded-xl border border-slate-700 bg-obsidian-950 px-4 py-2.5 text-xs text-white placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={busy || input.trim().length < 2}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold px-4 py-2.5 text-xs"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          <span>إرسال</span>
        </button>
      </form>
    </section>
  );
}
