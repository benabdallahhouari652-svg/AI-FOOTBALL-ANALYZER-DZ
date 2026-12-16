"use client";

// ============================================================================
// Stage 6: Visual Analysis Studio — the video player with an annotation
// engine (Canvas) + tactical pitch + heatmaps, all synced to the playhead.
//
// Credibility: every mark derives from observed samples; interpolated frames
// are drawn dashed and labelled «تقديري»; pass candidates require evidence;
// no speed/distance claims (normalized camera units only).
// ============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Eye, Flame, Map as MapIcon, Video, AlertTriangle } from "lucide-react";
import GkAnalysisCard from "./GkAnalysisCard";
import TacticalPitch from "./TacticalPitch";
import { formatTimeMMSS } from "@/lib/time";
import type { MatchRecord, PlayerRecord, TrackingResultRecord } from "@/lib/types";
import {
  buildAnnotationTimeline,
  buildGkAnalysis,
  buildHeatmap,
  buildPressureCells,
  buildTacticalLayout,
  buildTrackIndex,
  buildTrails,
  defaultVisualWindow,
  detectPassCandidates,
  detectTransitions,
  sampleVisualFrame,
  type AnnotationTimeline,
  type TrackMeta,
  type VisualMode,
} from "@/lib/visual-engine";

const MODES: Array<{ id: VisualMode; label: string; icon: React.ElementType }> = [
  { id: "original", label: "الفيديو الأصلي", icon: Video },
  { id: "annotated", label: "مع الرسومات", icon: Eye },
  { id: "tactical", label: "الخريطة التكتيكية", icon: MapIcon },
  { id: "heatmap", label: "الخريطة الحرارية", icon: Flame },
];

const PRESS_RADIUS = 0.16;

export interface StudioCaptureHandle {
  capture: (t: number) => Promise<string | null>;
}

export interface VisualAnalysisStudioProps {
  match: MatchRecord;
  tracking: TrackingResultRecord | null;
  players: PlayerRecord[];
  captureRef?: React.MutableRefObject<StudioCaptureHandle | null>;
}

export function VisualAnalysisStudio({
  match,
  tracking,
  players,
  captureRef,
}: VisualAnalysisStudioProps) {
  const [mode, setMode] = useState<VisualMode>("annotated");
  const [playheadT, setPlayheadT] = useState(0);
  const [videoAspect, setVideoAspect] = useState<string | null>(null);
  const [captureBusy, setCaptureBusy] = useState(false);
  const [heatWindow, setHeatWindow] = useState({ start: 0, end: 0 });
  const [exportState, setExportState] = useState<{
    status: "idle" | "running" | "ready" | "failed";
    progress: number;
    error?: string | null;
    videoUrl?: string | null;
  }>({ status: "idle", progress: 0 });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef<VisualMode>(mode);
  modeRef.current = mode;

  const index: Map<number, TrackMeta> = useMemo(
    () => (tracking ? buildTrackIndex(tracking, players) : new Map()),
    [tracking, players]
  );
  const timeline: AnnotationTimeline = useMemo(
    () => (tracking ? buildAnnotationTimeline(tracking, index) : { snapshots: [], minT: 0, maxT: 0, sampleInterval: 0, hasData: false }),
    [tracking, index]
  );

  const windowInit = useRef(false);
  useEffect(() => {
    if (!windowInit.current && timeline.hasData) {
      setHeatWindow(defaultVisualWindow(timeline));
      windowInit.current = true;
    }
  }, [timeline]);

  const passAnalysis = useMemo(() => detectPassCandidates(timeline), [timeline]);
  const transitions = useMemo(() => detectTransitions(timeline), [timeline]);
  const pressureCells = useMemo(
    () => buildPressureCells(timeline, timeline.hasData ? heatWindow : undefined),
    [timeline, heatWindow]
  );
  const layout = useMemo(() => {
    if (!tracking) return null;
    return buildTacticalLayout(tracking, index, heatWindow, pressureCells, transitions);
  }, [tracking, index, heatWindow, pressureCells, transitions]);

  const heatByTeam = useMemo(() => {
    if (!tracking) return null;
    return {
      teamOne: buildHeatmap(tracking, (t) => t.teamSide === "team_one", heatWindow),
      teamTwo: buildHeatmap(tracking, (t) => t.teamSide === "team_two", heatWindow),
      all: buildHeatmap(tracking, () => true, heatWindow),
    };
  }, [tracking, heatWindow]);

  const gkAnalysis = useMemo(
    () => (tracking ? buildGkAnalysis(tracking, players, heatWindow) : null),
    [tracking, players, heatWindow]
  );

  const teamColor = useCallback(
    (side: string) =>
      side === "team_one"
        ? match.teamOneColor
        : side === "team_two"
          ? match.teamTwoColor
          : "#94a3b8",
    [match.teamOneColor, match.teamTwoColor]
  );
  const teamLabel = useCallback(
    (side: string) =>
      side === "team_one"
        ? match.teamOneName
        : side === "team_two"
          ? match.teamTwoName
          : "غير مؤكد",
    [match.teamOneName, match.teamTwoName]
  );

  // -------------------------------------------------------------------------
  // Canvas annotation drawing (shared by live overlay + report capture)
  // -------------------------------------------------------------------------
  const drawFrame = useCallback(
    (ctx: CanvasRenderingContext2D, cw: number, ch: number, t: number) => {
      ctx.clearRect(0, 0, cw, ch);
      if (!timeline.hasData) return;
      const frame = sampleVisualFrame(timeline, t);
      const { trails, arrows } = buildTrails(timeline, t, 2.0);

      // Trails (observed sample points) + direction arrows
      for (const [, pts] of trails) {
        if (pts.length < 2) continue;
        ctx.beginPath();
        pts.forEach((p, i) => {
          const x = p.x * cw;
          const y = p.y * ch;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = Math.max(1.5, cw * 0.0025);
        ctx.setLineDash([cw * 0.012, cw * 0.01]);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const p of pts) {
          ctx.beginPath();
          ctx.arc(p.x * cw, p.y * ch, Math.max(2, cw * 0.0035), 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255,255,255,0.8)";
          ctx.fill();
        }
      }
      for (const a of arrows) {
        const x1 = a.from.x * cw;
        const y1 = a.from.y * ch;
        const x2 = a.to.x * cw;
        const y2 = a.to.y * ch;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = Math.max(2, cw * 0.004);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const head = cw * 0.018;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
        ctx.stroke();
      }

      // Player boxes + IDs + jersey (only when resolved) + team + confidence
      ctx.font = `700 ${Math.max(12, cw * 0.016)}px system-ui, sans-serif`;
      for (const e of frame.entities) {
        const x1 = e.bbox.x1 * cw;
        const y1 = e.bbox.y1 * ch;
        const x2 = e.bbox.x2 * cw;
        const y2 = e.bbox.y2 * ch;
        const color = teamColor(e.teamSide);
        ctx.strokeStyle = color;
        ctx.lineWidth = frame.observed ? Math.max(2.5, cw * 0.004) : Math.max(1.6, cw * 0.003);
        ctx.setLineDash(frame.observed ? [] : [cw * 0.014, cw * 0.01]);
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
        ctx.setLineDash([]);

        // Label chip: jersey when confirmed (linked or OCR-read), else track id
        const jerseyTxt =
          e.jersey !== null
            ? e.jerseySource === "ocr"
              ? `#${e.jersey} · OCR ${Math.round(e.jerseyConfidence * 100)}%`
              : `#${e.jersey}`
            : `#${e.trackId}`;
        const teamPct = Math.round(
          (e.teamSide === "uncertain" ? e.kitConfidence : e.teamConfidence) * 100
        );
        const subTxt = `${teamLabel(e.teamSide)} · ${teamPct}%`;
        const padX = 6;
        const chipH = Math.max(18, cw * 0.024);
        const w1 = ctx.measureText(jerseyTxt).width + padX * 2;
        const w2 = ctx.measureText(subTxt).width + padX * 2;
        const chipY = Math.max(0, y1 - chipH * 2 - 2);
        ctx.fillStyle = color;
        ctx.fillRect(x1, chipY, w1, chipH);
        ctx.fillStyle = "#0f172a";
        ctx.fillText(jerseyTxt, x1 + padX, chipY + chipH * 0.72);
        ctx.fillStyle = "rgba(15,23,42,0.85)";
        ctx.fillRect(x1, chipY + chipH, w2, chipH);
        ctx.fillStyle = "#f8fafc";
        ctx.font = `600 ${Math.max(11, cw * 0.014)}px system-ui, sans-serif`;
        ctx.fillText(subTxt, x1 + padX, chipY + chipH + chipH * 0.72);
        ctx.font = `700 ${Math.max(12, cw * 0.016)}px system-ui, sans-serif`;
        if (e.playerName) {
          ctx.fillStyle = "rgba(2,6,23,0.8)";
          ctx.fillRect(x1, y2, ctx.measureText(e.playerName).width + padX * 2, chipH);
          ctx.fillStyle = "#e2e8f0";
          ctx.fillText(e.playerName, x1 + padX, y2 + chipH * 0.72);
        }
      }

      // Ball
      if (frame.ball) {
        const bx = frame.ball.center.x * cw;
        const by = frame.ball.center.y * ch;
        const r = Math.max(7, cw * 0.013);
        ctx.beginPath();
        ctx.arc(bx, by, r, 0, Math.PI * 2);
        ctx.strokeStyle = "#facc15";
        ctx.lineWidth = Math.max(2, cw * 0.0035);
        ctx.stroke();
        ctx.fillStyle = "rgba(250,204,21,0.35)";
        ctx.fill();
        ctx.font = `700 ${Math.max(11, cw * 0.014)}px system-ui, sans-serif`;
        ctx.fillStyle = "#fde68a";
        ctx.fillText(`كرة ${Math.round(frame.ball.confidence * 100)}%`, bx + r + 4, by + r * 0.4);
      }

      // Live pressure zones (opponents inside radius of the ball — observed)
      if (frame.ball) {
        const bx = frame.ball.center.x;
        const by = frame.ball.center.y;
        let nearest: { trackId: number; teamSide: string; d: number } | null = null;
        for (const e of frame.entities) {
          const d = Math.hypot(e.center.x - bx, e.center.y - by);
          if (!nearest || d < nearest.d) nearest = { trackId: e.trackId, teamSide: e.teamSide, d };
        }
        if (nearest) {
          const COLS = 12;
          const ROWS = 7;
          for (const e of frame.entities) {
            if (e.trackId === nearest.trackId || e.teamSide === nearest.teamSide) continue;
            const d = Math.hypot(e.center.x - bx, e.center.y - by);
            if (d > PRESS_RADIUS) continue;
            const gx = Math.min(COLS - 1, Math.max(0, Math.floor(e.center.x * COLS)));
            const gy = Math.min(ROWS - 1, Math.max(0, Math.floor(e.center.y * ROWS)));
            ctx.fillStyle = "rgba(239,68,68,0.22)";
            ctx.strokeStyle = "rgba(239,68,68,0.7)";
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 4]);
            ctx.fillRect((gx / COLS) * cw, (gy / ROWS) * ch, cw / COLS, ch / ROWS);
            ctx.strokeRect((gx / COLS) * cw, (gy / ROWS) * ch, cw / COLS, ch / ROWS);
            ctx.setLineDash([]);
          }
        }
      }

      // Pass candidates (evidence-gated) — dashed pink A→B while in range
      for (const p of passAnalysis.candidates) {
        if (t < p.t1 - 0.1 || t > p.t2 + 1.0) continue;
        const x1 = p.fromPos.x * cw;
        const y1 = p.fromPos.y * ch;
        const x2 = p.toPos.x * cw;
        const y2 = p.toPos.y * ch;
        ctx.strokeStyle = "#f472b6";
        ctx.lineWidth = Math.max(2, cw * 0.004);
        ctx.setLineDash([cw * 0.016, cw * 0.012]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.setLineDash([]);
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = cw * 0.018;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45));
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45));
        ctx.stroke();
        const midX = (x1 + x2) / 2;
        const midY = (y1 + y2) / 2;
        const txt = `مرشح تمريرة ${Math.round(p.confidence * 100)}%`;
        ctx.font = `700 ${Math.max(12, cw * 0.016)}px system-ui, sans-serif`;
        const tw = ctx.measureText(txt).width + 12;
        ctx.fillStyle = "rgba(15,23,42,0.85)";
        ctx.fillRect(midX - tw / 2, midY - 26, tw, 22);
        ctx.fillStyle = "#f9a8d4";
        ctx.fillText(txt, midX - tw / 2 + 6, midY - 9);
      }

      // Observed possession-transition banner
      for (const tr of transitions) {
        if (Math.abs(t - tr.t) > 0.8) continue;
        const txt = `انتقال قريب من الكرة: ${teamLabel(tr.fromTeam)} ← ${teamLabel(tr.toTeam)} (${tr.t.toFixed(1)}s)`;
        ctx.font = `800 ${Math.max(13, cw * 0.018)}px system-ui, sans-serif`;
        const tw = ctx.measureText(txt).width + 20;
        ctx.fillStyle = "rgba(15,23,42,0.88)";
        ctx.fillRect(cw / 2 - tw / 2, 10, tw, 30);
        ctx.fillStyle = "#f472b6";
        ctx.fillText(txt, cw / 2 - tw / 2 + 10, 31);
        break;
      }

      // HUD: timestamp + observed/estimated state
      const hud = `${formatTimeMMSS(t)} · ${frame.observed ? "لقطة مرصودة" : "تقدير بين لقطتين"}`;
      ctx.font = `700 ${Math.max(12, cw * 0.016)}px system-ui, sans-serif`;
      const hw = ctx.measureText(hud).width + 16;
      ctx.fillStyle = "rgba(2,6,23,0.8)";
      ctx.fillRect(8, ch - 34, hw, 26);
      ctx.fillStyle = frame.observed ? "#6ee7b7" : "#fcd34d";
      ctx.fillText(hud, 16, ch - 15);
    },
    [timeline, passAnalysis, transitions, teamColor, teamLabel]
  );

  // -------------------------------------------------------------------------
  // rAF loop: keep canvas synced with video time (spec: exact sync)
  // -------------------------------------------------------------------------
  useEffect(() => {
    let raf = 0;
    let lastPushed = -1;
    const loop = () => {
      const v = videoRef.current;
      const c = canvasRef.current;
      if (v && c) {
        const t = v.currentTime;
        if (modeRef.current === "annotated" && v.readyState >= 2) {
          const ctx = c.getContext("2d");
          if (ctx) drawFrame(ctx, c.width, c.height, t);
        }
        if (Math.abs(t - lastPushed) >= 0.2) {
          lastPushed = t;
          setPlayheadT(t);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [drawFrame]);

  // Canvas natural size = video natural size (annotation coordinate space)
  const onLoadedMetadata = useCallback(() => {
    const v = videoRef.current;
    const c = canvasRef.current;
    if (!v || !c) return;
    if (v.videoWidth > 0) {
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      setVideoAspect(`${v.videoWidth} / ${v.videoHeight}`);
    }
  }, []);

  // Capture an annotated still (real frame + overlays) for reports
  useEffect(() => {
    if (!captureRef) return;
    captureRef.current = {
      capture: (t: number) =>
        new Promise<string | null>((resolve) => {
          const v = videoRef.current;
          if (!v || !timeline.hasData || v.videoWidth === 0) {
            resolve(null);
            return;
          }
          setCaptureBusy(true);
          const naturalW = v.videoWidth;
          const naturalH = v.videoHeight;
          const targetW = Math.min(960, naturalW);
          const targetH = Math.round((targetW * naturalH) / naturalW);
          const finish = () => {
            try {
              const off = document.createElement("canvas");
              off.width = targetW;
              off.height = targetH;
              const ctx = off.getContext("2d");
              if (!ctx) {
                resolve(null);
                return;
              }
              ctx.drawImage(v, 0, 0, targetW, targetH);
              drawFrame(ctx, targetW, targetH, t);
              resolve(off.toDataURL("image/jpeg", 0.78));
            } catch {
              resolve(null);
            } finally {
              setCaptureBusy(false);
              v.removeEventListener("seeked", onSeeked);
            }
          };
          const onSeeked = () => finish();
          if (Math.abs(v.currentTime - t) < 0.05) {
            finish();
            return;
          }
          v.pause();
          v.addEventListener("seeked", onSeeked, { once: true });
          v.currentTime = t;
          window.setTimeout(() => {
            if (v.readyState >= 2) finish();
          }, 2500);
        }),
    };
    return () => {
      captureRef.current = null;
    };
  }, [captureRef, drawFrame, timeline]);

  const hasTracking = Boolean(tracking && timeline.hasData);

  // Stage 6: export the analyzed copy (separate MP4 — original untouched)
  const pollRef = useRef<number | null>(null);
  const startExport = useCallback(async () => {
    if (!tracking) return;
    setExportState({ status: "running", progress: 0 });
    try {
      const res = await fetch(`/api/jobs/${tracking.jobId}/render`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setExportState({ status: "failed", progress: 0, error: data.error || "تعذر بدء التصدير." });
        return;
      }
      let tries = 0;
      if (pollRef.current) window.clearInterval(pollRef.current);
      pollRef.current = window.setInterval(async () => {
        tries += 1;
        try {
          const s = await fetch(`/api/jobs/${tracking.jobId}/render?probe=1`);
          const st = await s.json().catch(() => ({ status: "idle" }));
          if (st.status === "ready") {
            setExportState({ status: "ready", progress: 100, videoUrl: st.videoUrl });
            if (pollRef.current) window.clearInterval(pollRef.current);
          } else if (st.status === "failed") {
            setExportState({ status: "failed", progress: 0, error: st.error || "فشل التصدير." });
            if (pollRef.current) window.clearInterval(pollRef.current);
          } else {
            setExportState({ status: "running", progress: st.progress ?? 0 });
          }
        } catch {
          /* transient */
        }
        if (tries > 120 && pollRef.current) {
          window.clearInterval(pollRef.current);
          setExportState((prev) =>
            prev.status === "running"
              ? { status: "failed", progress: prev.progress, error: "انتهت المهلة دون اكتمال." }
              : prev
          );
        }
      }, 1500);
    } catch {
      setExportState({ status: "failed", progress: 0, error: "تعذر الاتصال بخدمة المعالجة." });
    }
  }, [tracking]);

  useEffect(
    () => () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    },
    []
  );

  return (
    <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h3 className="text-sm font-extrabold text-white">
          استوديو التحليل البصري — رسم مباشر فوق الفيديو
        </h3>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="أوضاع العرض">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(m.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                    : "border-slate-700 bg-obsidian-950 text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {!hasTracking && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            لا توجد نتائج تتبّع (المرحلة 2) لهذه المباراة بعد — شغّل المعالجة أولاً ليُبنى الاستوديو
            على بيانات مرصودة حقيقية (لا يُرسم شيء على فارغ).
          </span>
        </div>
      )}

      {hasTracking && (
        <>
          {/* Video + annotation canvas (exact sync via rAF) */}
          <div
            className="relative overflow-hidden rounded-xl bg-black border border-slate-800"
            style={videoAspect ? { aspectRatio: videoAspect } : undefined}
          >
            <video
              ref={videoRef}
              src={`/api/videos/${match.id}/stream`}
              controls
              preload="metadata"
              onLoadedMetadata={onLoadedMetadata}
              className="absolute inset-0 h-full w-full object-contain"
            />
            <canvas
              ref={canvasRef}
              className={`pointer-events-none absolute inset-0 h-full w-full ${
                mode === "annotated" ? "opacity-100" : "opacity-0"
              }`}
            />
          </div>

          {/* Legend / honesty strip */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border-2 border-emerald-400" />
              صندوق مرسود (لقطة عينة)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm border-2 border-dashed border-amber-300" />
              تقدير بين لقطتين
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm bg-yellow-400/70" />
              الكرة
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-sm bg-red-500/40 border border-dashed border-red-400" />
              منطقة ضغط مرصودة
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-5 bg-sky-400" />
              اتجاه حركة
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-pink-400" />
              مرشح تمريرة (بدرجة ثقة)
            </span>
            {captureBusy && <span className="text-emerald-300">جارٍ الالتقاط…</span>}
          </div>

          {/* Analyzed-copy export (original file is never modified) */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-obsidian-950/70 px-4 py-2.5 text-xs">
            <button
              type="button"
              onClick={startExport}
              disabled={exportState.status === "running"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-50 text-sky-200 font-bold px-3 py-1.5"
            >
              <Video className="h-3.5 w-3.5" />
              {exportState.status === "running"
                ? `جارٍ التصدير… ${exportState.progress}%`
                : exportState.status === "ready"
                  ? "إعادة تصدير النسخة المعلّمة"
                  : "تصدير النسخة المعلّمة (MP4)"}
            </button>
            {exportState.status === "running" && (
              <div className="h-1.5 flex-1 min-w-[120px] max-w-[260px] rounded bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all"
                  style={{ width: `${Math.max(4, exportState.progress)}%` }}
                />
              </div>
            )}
            {exportState.status === "ready" && exportState.videoUrl && (
              <a
                href={exportState.videoUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 px-3 py-1.5 font-bold text-emerald-200"
              >
                فتح النسخة المعلّمة (الملف الأصلي محفوظ دون تعديل)
              </a>
            )}
            {exportState.status === "failed" && (
              <span className="text-rose-300">{exportState.error}</span>
            )}
            <span className="text-slate-500">
              النص على الفيديو بالإنجليزية (حدود OpenCV)؛ الأسماء العربية تظهر في الطبقة التفاعلية والتقارير.
            </span>
          </div>

          {/* Evidence lists */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5 space-y-2">
              <div className="font-bold text-slate-200">
                مرشحات التمرير ({passAnalysis.candidates.length})
              </div>
              {passAnalysis.candidates.length === 0 ? (
                <p className="text-slate-500 leading-5">{passAnalysis.note}</p>
              ) : (
                <ul className="space-y-1.5">
                  {passAnalysis.candidates.map((p, i) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        className="text-right text-slate-300 hover:text-pink-300 underline decoration-dotted"
                        onClick={() => {
                          const v = videoRef.current;
                          if (v) v.currentTime = p.t1;
                        }}
                      >
                        #{p.fromTrackId} ← #{p.toTrackId} · {p.t1.toFixed(1)}s→{p.t2.toFixed(1)}s
                      </button>
                      <span className="font-mono text-pink-300">
                        {Math.round(p.confidence * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3.5 space-y-2">
              <div className="font-bold text-slate-200">
                تغيّرات القرب من الكرة ({transitions.length})
              </div>
              {transitions.length === 0 ? (
                <p className="text-slate-500 leading-5">
                  لا تغيّرات مرصودة بين الفريقين داخل النطاق (يلزم وجود الكرة ولاعبين من الفريقين).
                </p>
              ) : (
                <ul className="space-y-1 text-slate-300">
                  {transitions.slice(0, 6).map((tr, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <button
                        type="button"
                        className="hover:text-emerald-300 underline decoration-dotted"
                        onClick={() => {
                          const v = videoRef.current;
                          if (v) v.currentTime = tr.t;
                        }}
                      >
                        {teamLabel(tr.fromTeam)} ← {teamLabel(tr.toTeam)}
                      </button>
                      <span className="font-mono text-slate-500">{tr.t.toFixed(1)}s</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Tactical map / heatmap views (synced to playhead) */}
          {(mode === "tactical" || mode === "heatmap") && (
            <TacticalPitch
              teamOneColor={match.teamOneColor}
              teamTwoColor={match.teamTwoColor}
              teamOneName={match.teamOneName}
              teamTwoName={match.teamTwoName}
              layout={layout}
              heat={mode === "heatmap" && heatByTeam ? heatByTeam.all : null}
              playhead={sampleVisualFrame(timeline, playheadT)}
              trails={buildTrails(timeline, playheadT, 2.5).trails}
              transitions={transitions}
              pressure={pressureCells}
              heatMode={mode === "heatmap"}
              window={heatWindow}
              onWindowChange={setHeatWindow}
              sampleTotal={mode === "heatmap" && heatByTeam ? heatByTeam.all.totalPoints : 0}
            />
          )}

          {/* Heatmap per-team breakdown */}
          {mode === "heatmap" && heatByTeam && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                <span className="font-bold" style={{ color: match.teamOneColor }}>
                  {match.teamOneName}
                </span>
                <span className="mr-2 text-slate-400">
                  {heatByTeam.teamOne.totalPoints} موضعاً · أعلى تكرار {heatByTeam.teamOne.maxCount}
                </span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-obsidian-950/70 p-3">
                <span className="font-bold" style={{ color: match.teamTwoColor }}>
                  {match.teamTwoName}
                </span>
                <span className="mr-2 text-slate-400">
                  {heatByTeam.teamTwo.totalPoints} موضعاً · أعلى تكرار {heatByTeam.teamTwo.maxCount}
                </span>
              </div>
            </div>
          )}

          {/* Goalkeeper graphical analysis */}
          {gkAnalysis && (
            <GkAnalysisCard
              analysis={gkAnalysis}
              teamOneColor={match.teamOneColor}
              teamTwoColor={match.teamTwoColor}
            />
          )}

          <p className="text-[11px] leading-5 text-slate-500">
            {tracking?.calibrationNote} الرسومات مبنية على {timeline.snapshots.length} لقطة عينة
            (فترة {formatTimeMMSS(timeline.minT)} → {formatTimeMMSS(timeline.maxT)}، بمعدل عينة{" "}
            {timeline.sampleInterval.toFixed(2)}s). الرقم من OCR يُعرض بدرجة ثقته، والرقم المرتبط
            بالقائمة يُعرض كمعتمد.
          </p>
        </>
      )}
    </section>
  );
}

export default VisualAnalysisStudio;
