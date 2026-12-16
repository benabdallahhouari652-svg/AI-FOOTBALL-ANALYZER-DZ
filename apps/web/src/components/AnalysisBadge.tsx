import React from "react";
import type { AnalysisType, JobStatus } from "@/lib/types";

const JOB_STATUS_STYLES: Record<JobStatus, { label: string; className: string }> = {
  queued_stage1: {
    label: "جاهز (المرحلة 1)",
    className: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  },
  queued_worker: {
    label: "في قائمة المعالجة",
    className: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  },
  processing: {
    label: "قيد المعالجة",
    className: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  completed: {
    label: "مكتمل",
    className: "border-emerald-400/50 bg-emerald-500/20 text-emerald-200",
  },
  failed: {
    label: "فشل",
    className: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  },
  cancelled: {
    label: "ملغاة",
    className: "border-slate-500/40 bg-slate-500/10 text-slate-300",
  },
};

const ANALYSIS_TYPE_LABELS: Record<AnalysisType, string> = {
  comprehensive: "تحليل شامل",
  defensive: "تحليل دفاعي",
  offensive: "تحليل هجومي",
  tactical: "تحليل تكتيكي",
  goalkeeper: "تحليل حارس المرمى",
  individual: "تحليل لاعب محدد",
};

export function JobStatusBadge({ status }: { status: JobStatus }) {
  const meta = JOB_STATUS_STYLES[status] || JOB_STATUS_STYLES.queued_stage1;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

export function AnalysisTypeBadge({ type }: { type: AnalysisType }) {
  return (
    <span className="inline-flex items-center rounded-lg border border-slate-700 bg-obsidian-800 px-2.5 py-0.5 text-xs font-medium text-slate-200">
      {ANALYSIS_TYPE_LABELS[type] || type}
    </span>
  );
}
