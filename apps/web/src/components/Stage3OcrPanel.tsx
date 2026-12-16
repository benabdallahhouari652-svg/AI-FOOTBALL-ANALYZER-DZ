"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Camera,
  Link2,
  Loader2,
  ScanLine,
  Unlink,
  UserPlus,
} from "lucide-react";
import { formatTimeMMSS } from "@/lib/time";
import type {
  AnalysisJobRecord,
  JerseyOcrState,
  MatchWithJobs,
  PlayerRecord,
  TrackingResultRecord,
} from "@/lib/types";

interface Stage3OcrPanelProps {
  match: MatchWithJobs;
  jobs: AnalysisJobRecord[];
  initialResults: Record<string, TrackingResultRecord>;
  players: PlayerRecord[];
  onPlayersChange: (next: PlayerRecord[]) => void;
  onJumpToTimestamp: (sec: number) => void;
}

const STATE_BADGE: Record<
  JerseyOcrState,
  { label: string; className: string }
> = {
  read: { label: "مقروء", className: "bg-emerald-500/15 text-emerald-300" },
  uncertain: { label: "غير مؤكد", className: "bg-amber-500/15 text-amber-300" },
  failed: { label: "لم يُقرأ", className: "bg-rose-500/15 text-rose-300" },
  unavailable: {
    label: "محرك غير متاح",
    className: "bg-slate-500/15 text-slate-300",
  },
};

const REASON_LABELS: Record<string, string> = {
  team_unclassified: "فريق غير مصنّف",
  ocr_uncertain: "قراءة رقم غير مؤكدة",
  ocr_failed: "تعذّرت قراءة الرقم",
  ocr_unavailable: "محرك OCR غير متاح",
  ocr_read: "",
};

export function Stage3OcrPanel({
  match,
  jobs,
  initialResults,
  players,
  onPlayersChange,
  onJumpToTimestamp,
}: Stage3OcrPanelProps) {
  const jobsWithResult = useMemo(
    () => jobs.filter((j) => initialResults[j.id]),
    [jobs, initialResults]
  );
  const [selectedJobId, setSelectedJobId] = useState<string>(
    jobsWithResult[0]?.id || jobs[0]?.id || ""
  );
  const [busyTrackId, setBusyTrackId] = useState<number | null>(null);
  const [trackSelection, setTrackSelection] = useState<Record<number, string>>({});
  const [jerseyDraft, setJerseyDraft] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [creatingFor, setCreatingFor] = useState<number | null>(null);
  const [newName, setNewName] = useState("");

  const selectedJob = jobs.find((j) => j.id === selectedJobId) || jobsWithResult[0] || jobs[0] || null;
  const result = selectedJob ? initialResults[selectedJob.id] || null : null;

  const linkedByTrack = useMemo(() => {
    const map = new Map<number, PlayerRecord>();
    for (const p of players) {
      for (const tid of p.trackerIds || []) map.set(tid, p);
    }
    return map;
  }, [players]);

  if (!selectedJob || !result) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-obsidian-900/90 p-5 text-center space-y-2">
        <ScanLine className="h-6 w-6 text-slate-500 mx-auto" />
        <p className="text-sm font-bold text-slate-200">
          قراءة أرقام القمصان (OCR) تظهر بعد تشغيل الكشف والتتبع للمرحلة 2
        </p>
        <p className="text-xs text-slate-400">
          لا يُعرض أي رقم كحقيقة قبل قراءته من الإطارات بدرجة ثقة كافية — والتصحيح اليدوي لك دائماً.
        </p>
      </section>
    );
  }

  // Narrowed copy usable inside helper functions below
  const trackingResult = result;

  const reads = result.tracks.filter((t) => t.jerseyOcr?.state === "read");
  const uncertainOcr = result.tracks.filter((t) => t.jerseyOcr?.state === "uncertain");
  const failed = result.tracks.filter(
    (t) => t.jerseyOcr?.state === "failed" || t.jerseyOcr?.state === "unavailable"
  );
  const uncertainCases = result.uncertainCases || [];

  async function linkTrack(trackId: number, playerId: string) {
    if (!selectedJob || !playerId) return;
    setError(null);
    setBusyTrackId(trackId);
    try {
      const res = await fetch("/api/tracks/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "link",
          jobId: selectedJob.id,
          trackId,
          playerId,
        }),
      });
      const data = (await res.json()) as { player?: PlayerRecord; error?: string };
      if (!res.ok || !data.player) {
        setError(data.error || "تعذر ربط المسار.");
        return;
      }
      onPlayersChange(players.map((p) => (p.id === data.player!.id ? data.player! : p)));
    } finally {
      setBusyTrackId(null);
    }
  }

  async function unlinkTrack(trackId: number, playerId: string) {
    setError(null);
    setBusyTrackId(trackId);
    try {
      const res = await fetch("/api/tracks/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "unlink", playerId, trackId }),
      });
      const data = (await res.json()) as { player?: PlayerRecord; error?: string };
      if (!res.ok || !data.player) {
        setError(data.error || "تعذر إلغاء الربط.");
        return;
      }
      onPlayersChange(players.map((p) => (p.id === data.player!.id ? data.player! : p)));
    } finally {
      setBusyTrackId(null);
    }
  }

  async function saveJersey(player: PlayerRecord, trackId: number) {
    const raw = jerseyDraft[trackId] ?? String(player.jerseyNumber ?? "");
    const num = raw.trim() === "" ? null : Number(raw);
    if (num !== null && (!Number.isInteger(num) || num < 0 || num > 99)) {
      setError("رقم القميص يجب أن يكون بين 0 و 99.");
      return;
    }
    setError(null);
    setBusyTrackId(trackId);
    try {
      const res = await fetch(`/api/players/${player.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jerseyNumber: num, verifiedByCoach: true }),
      });
      const data = (await res.json()) as { player?: PlayerRecord; error?: string };
      if (!res.ok || !data.player) {
        setError(data.error || "تعذر حفظ الرقم.");
        return;
      }
      onPlayersChange(players.map((p) => (p.id === data.player!.id ? data.player! : p)));
    } finally {
      setBusyTrackId(null);
    }
  }

  async function createAndLink(trackId: number) {
    if (!selectedJob || !newName.trim()) return;
    setError(null);
    setBusyTrackId(trackId);
    try {
      const track = trackingResult.tracks.find((t) => t.trackId === trackId);
      const createRes = await fetch("/api/players", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          matchId: match.id,
          teamSide: track?.teamSide === "team_two" ? "team_two" : "team_one",
          playerName: newName.trim(),
          jerseyNumber:
            track?.jerseyOcr?.state === "read" ? track.jerseyOcr.number : null,
          position: "غير محدد",
        }),
      });
      const created = (await createRes.json()) as { player?: PlayerRecord; error?: string };
      if (!createRes.ok || !created.player) {
        setError(created.error || "تعذر إنشاء اللاعب.");
        return;
      }
      const linkRes = await fetch("/api/tracks/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "link",
          jobId: selectedJob.id,
          trackId,
          playerId: created.player.id,
        }),
      });
      const linked = (await linkRes.json()) as { player?: PlayerRecord; error?: string };
      const finalPlayer = linked.player || created.player;
      onPlayersChange([...players, finalPlayer]);
      setNewName("");
      setCreatingFor(null);
    } finally {
      setBusyTrackId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-sky-500/25 bg-obsidian-900/95 p-5 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
            <ScanLine className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-white">
              قراءة أرقام القمصان وتصحيح الأرقام يدوياً (المرحلة 3)
            </h3>
            <p className="text-xs text-slate-400">
              محرك OCR: <span className="font-mono text-sky-300">{result.ocrEngine || "غير معلن"}</span> ·
              كل قراءة مرتبطة بلقطة الإطار ودرجة الثقة، وحالات عدم اليقين تُسجَّل ولا تُخفى.
            </p>
          </div>
        </div>

        {jobsWithResult.length > 1 && (
          <select
            value={selectedJob.id}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="rounded-xl border border-slate-700 bg-obsidian-950 px-3 py-2 text-xs text-white"
          >
            {jobsWithResult.map((j) => (
              <option key={j.id} value={j.id}>
                {formatTimeMMSS(j.startTimeSec)} → {formatTimeMMSS(j.endTimeSec)}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Summary chips */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
          <p className="text-[11px] text-emerald-300">أرقام مقروءة بثقة</p>
          <p className="text-xl font-extrabold text-white mt-1 tabular-nums">{reads.length}</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5">
          <p className="text-[11px] text-amber-300">قراءات غير مؤكدة</p>
          <p className="text-xl font-extrabold text-white mt-1 tabular-nums">{uncertainOcr.length}</p>
        </div>
        <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5">
          <p className="text-[11px] text-rose-300">لم تُقرأ</p>
          <p className="text-xl font-extrabold text-white mt-1 tabular-nums">{failed.length}</p>
        </div>
        <div className="rounded-xl border border-slate-700 bg-obsidian-950/70 p-3.5">
          <p className="text-[11px] text-slate-400">حالات مراجعة إجمالية</p>
          <p className="text-xl font-extrabold text-white mt-1 tabular-nums">{uncertainCases.length}</p>
        </div>
      </div>

      {/* Uncertain cases log */}
      {uncertainCases.length > 0 && (
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 px-4 py-3 space-y-2">
          <p className="text-xs font-extrabold text-amber-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            سجل الحالات غير المؤكدة ({uncertainCases.length}) — تحتاج قرار المدرب
          </p>
          <div className="flex flex-wrap gap-2">
            {uncertainCases.slice(0, 12).map((c) => (
              <span
                key={c.trackId}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-obsidian-950/70 px-2.5 py-1 text-[11px] text-amber-100"
              >
                <span className="font-mono font-bold">#{c.trackId}</span>
                {c.reasons
                  .map((r) => REASON_LABELS[r] || r)
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Tracks OCR table */}
      <div className="rounded-xl border border-slate-800 bg-obsidian-950/80 p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-sky-400" />
            <h4 className="text-sm font-extrabold text-white">
              جدول القراءة والربط اليدوي ({result.tracks.length} مسار)
            </h4>
          </div>
          <span className="text-[11px] text-slate-400">
            الرقم اليدوي يُعتمد دائماً فوق قراءة OCR
          </span>
        </div>

        <div className="overflow-x-auto max-h-[32rem] overflow-y-auto">
          <table className="w-full text-xs text-start">
            <thead className="text-[11px] text-slate-400 border-b border-slate-800 sticky top-0 bg-obsidian-950">
              <tr>
                <th className="py-2 px-2 text-start">المسار</th>
                <th className="py-2 px-2 text-start">القراءة (OCR)</th>
                <th className="py-2 px-2 text-start">الثقة</th>
                <th className="py-2 px-2 text-start">لقطة الدليل</th>
                <th className="py-2 px-2 text-start">اللاعب المرتبط</th>
                <th className="py-2 px-2 text-start">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {result.tracks.map((trk) => {
                const ocr = trk.jerseyOcr;
                const state: JerseyOcrState = ocr?.state || "unavailable";
                const badge = STATE_BADGE[state];
                const linked = linkedByTrack.get(trk.trackId) || null;
                const teamLabel =
                  trk.teamSide === "team_one"
                    ? match.teamOneName
                    : trk.teamSide === "team_two"
                    ? match.teamTwoName
                    : "غير مؤكد";

                return (
                  <tr key={trk.trackId} className="hover:bg-obsidian-900/60 align-middle">
                    <td className="py-2 px-2">
                      <span className="font-mono font-bold text-white">#{trk.trackId}</span>
                      <span
                        className={`ml-2 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          trk.teamSide === "team_one"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : trk.teamSide === "team_two"
                            ? "bg-sky-500/15 text-sky-300"
                            : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {teamLabel}
                      </span>
                    </td>
                    <td className="py-2 px-2">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.className}`}>
                        {badge.label}
                      </span>
                      {ocr?.number !== null && ocr?.number !== undefined && (
                        <span className="mr-2 inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 font-mono font-extrabold text-sky-200">
                          {ocr.number}
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2">
                      <div className="flex items-center gap-1.5">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full ${
                              (ocr?.confidence || 0) >= 0.55 ? "bg-emerald-500" : "bg-amber-500"
                            }`}
                            style={{ width: `${Math.round((ocr?.confidence || 0) * 100)}%` }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-slate-300">
                          {Math.round((ocr?.confidence || 0) * 100)}%
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {ocr ? `${ocr.readSamples}/${ocr.samples} عيّنات` : "—"}
                      </span>
                    </td>
                    <td className="py-2 px-2">
                      {ocr?.cropFilename ? (
                        <button
                          type="button"
                          onClick={() => onJumpToTimestamp(trk.firstSeenSec)}
                          className="block overflow-hidden rounded border border-slate-700 hover:border-sky-400"
                          title="عرض لقطة الدليل في الفيديو"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/jobs/${selectedJob.id}/frames/${ocr.cropFilename}`}
                            alt={`Crop #${trk.trackId}`}
                            className="h-9 w-14 object-cover bg-black"
                            loading="lazy"
                          />
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                    <td className="py-2 px-2">
                      {linked ? (
                        <div className="space-y-1">
                          <p className="font-bold text-white flex items-center gap-1">
                            <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" />
                            {linked.playerName}
                            {linked.jerseyNumber !== null && (
                              <span className="font-mono text-sky-300">#{linked.jerseyNumber}</span>
                            )}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {linked.verifiedByCoach ? "معتمد يدوياً" : "رقم من OCR — بانتظار اعتمادك"}
                          </p>
                        </div>
                      ) : (
                        <span className="text-slate-500">غير مرتبط</span>
                      )}
                    </td>
                    <td className="py-2 px-2">
                      {linked ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <input
                            type="number"
                            min={0}
                            max={99}
                            value={
                              jerseyDraft[trk.trackId] ?? String(linked.jerseyNumber ?? "")
                            }
                            onChange={(e) =>
                              setJerseyDraft((prev) => ({
                                ...prev,
                                [trk.trackId]: e.target.value,
                              }))
                            }
                            className="w-16 rounded border border-slate-700 bg-obsidian-900 px-1.5 py-1 font-mono text-[11px] text-white"
                            title="تصحيح الرقم يدوياً"
                          />
                          <button
                            type="button"
                            disabled={busyTrackId === trk.trackId}
                            onClick={() => saveJersey(linked, trk.trackId)}
                            className="rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-2 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                          >
                            {busyTrackId === trk.trackId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              "اعتماد الرقم"
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busyTrackId === trk.trackId}
                            onClick={() => unlinkTrack(trk.trackId, linked.id)}
                            className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-300 hover:bg-rose-500/20"
                            title="إلغاء الربط"
                          >
                            <Unlink className="h-3 w-3" />
                          </button>
                        </div>
                      ) : creatingFor === trk.trackId ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newName}
                            onChange={(e) => setNewName(e.target.value)}
                            placeholder="اسم اللاعب"
                            className="w-28 rounded border border-slate-700 bg-obsidian-900 px-2 py-1 text-[11px] text-white"
                          />
                          <button
                            type="button"
                            disabled={busyTrackId === trk.trackId || !newName.trim()}
                            onClick={() => createAndLink(trk.trackId)}
                            className="rounded-lg bg-sky-500/20 border border-sky-500/40 px-2 py-1 text-[10px] font-bold text-sky-200 disabled:opacity-50"
                          >
                            إنشاء وربط
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <select
                            value={trackSelection[trk.trackId] || ""}
                            onChange={(e) =>
                              setTrackSelection((prev) => ({
                                ...prev,
                                [trk.trackId]: e.target.value,
                              }))
                            }
                            className="rounded border border-slate-700 bg-obsidian-900 px-1.5 py-1 text-[11px] text-white max-w-[8.5rem]"
                          >
                            <option value="">اختر لاعباً…</option>
                            {players.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.playerName}
                                {p.jerseyNumber !== null ? ` #${p.jerseyNumber}` : ""}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={
                              busyTrackId === trk.trackId || !trackSelection[trk.trackId]
                            }
                            onClick={() =>
                              linkTrack(trk.trackId, trackSelection[trk.trackId])
                            }
                            className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-bold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                          >
                            {busyTrackId === trk.trackId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Link2 className="h-3 w-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCreatingFor(trk.trackId);
                              setNewName("");
                            }}
                            className="rounded-lg border border-slate-600 px-2 py-1 text-[10px] font-bold text-slate-300 hover:bg-slate-800"
                            title="إنشاء لاعب جديد وربطه"
                          >
                            <UserPlus className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
