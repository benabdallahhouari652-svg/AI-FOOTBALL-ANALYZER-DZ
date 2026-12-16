"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Printer } from "lucide-react";

interface ReportToolbarProps {
  matchId: string;
  matchTitle: string;
}

/** Stage 5: toolbar for the printable report (hidden when printing/PDF export). */
export function ReportToolbar({ matchId, matchTitle }: ReportToolbarProps) {
  const [printing, setPrinting] = useState(false);

  return (
    <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/25 bg-obsidian-900/95 p-4">
      <div className="space-y-1">
        <Link
          href={`/matches/${matchId}`}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400 hover:underline"
        >
          <ArrowRight className="h-3.5 w-3.5" />
          <span>العودة إلى صفحة المباراة</span>
        </Link>
        <h2 className="text-lg font-extrabold text-white">التقرير الفني الكامل — {matchTitle}</h2>
        <p className="text-xs text-slate-400">
          استخدم «طباعة / حفظ PDF» لتصدير نسخة PDF احترافية بالعربية من المتصفح (احفظ الملف بصيغة
          PDF من نافذة الطباعة).
        </p>
      </div>
      <button
        type="button"
        disabled={printing}
        onClick={() => {
          setPrinting(true);
          // Give images a beat to finish lazy-loading before the print dialog
          window.setTimeout(() => {
            window.print();
            setPrinting(false);
          }, 400);
        }}
        className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold px-5 py-3 text-sm shadow-lg shadow-emerald-950/40"
      >
        <Printer className="h-4 w-4" />
        <span>{printing ? "جارٍ تجهيز الطباعة…" : "طباعة / حفظ PDF"}</span>
      </button>
    </div>
  );
}
