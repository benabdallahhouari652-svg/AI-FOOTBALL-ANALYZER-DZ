import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import {
  getMatchById,
  getTrackingResultForJob,
  listAnalysisReports,
  listPlayers,
  saveAnalysisReport,
} from "@/lib/repository";
import { buildAnalysisReport } from "@/lib/analysis-engine";
import type { ReportType, ReportVisualEvidence } from "@/lib/types";

const REPORT_TYPES: ReportType[] = ["team", "tactical", "individual", "goalkeeper"];

/** GET: list persisted Stage-4 reports for a match (optionally one job). */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const { id } = await context.params;
  const jobId = req.nextUrl.searchParams.get("jobId") || undefined;
  const reports = listAnalysisReports(user.id, id, jobId);
  return NextResponse.json({ reports });
}

/** POST: (re)generate a Stage-4 analysis report from documented tracking data. */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      jobId?: string;
      reportType?: ReportType;
      targetPlayerId?: string | null;
      visualEvidence?: ReportVisualEvidence[];
    };

    if (!body.jobId || !body.reportType || !REPORT_TYPES.includes(body.reportType)) {
      return NextResponse.json(
        { error: "معرف المهمة ونوع التقرير مطلوبان (team | tactical | individual | goalkeeper)." },
        { status: 400 }
      );
    }

    const match = getMatchById(id, user.id);
    if (!match) {
      return NextResponse.json({ error: "المباراة غير موجودة." }, { status: 404 });
    }
    const job = match.jobs.find((j) => j.id === body.jobId);
    if (!job) {
      return NextResponse.json({ error: "مهمة التحليل غير موجودة." }, { status: 404 });
    }
    const tracking = getTrackingResultForJob(job.id, user.id);
    if (!tracking) {
      return NextResponse.json(
        {
          error:
            "نتائج معالجة الفيديو غير متوفرة لهذه المهمة — شغّل الكشف والتتبع (المرحلة 2) أولاً. لا يُولَّد تقرير ببيانات غير معالَجة.",
        },
        { status: 409 }
      );
    }

    const players = listPlayers(user.id, id);
    const payload = buildAnalysisReport(
      { match, job, tracking, players, targetPlayerId: body.targetPlayerId || null },
      body.reportType
    );

    // Stage 6: attach sanitized annotated stills (captured by the visual studio).
    if (Array.isArray(body.visualEvidence)) {
      const stills = body.visualEvidence
        .filter(
          (v) =>
            v &&
            typeof v.t === "number" &&
            typeof v.label === "string" &&
            typeof v.imageDataUrl === "string" &&
            v.imageDataUrl.startsWith("data:image/") &&
            v.imageDataUrl.length <= 400_000
        )
        .slice(0, 6)
        .map((v) => ({
          t: Math.round(v.t * 10) / 10,
          label: String(v.label).slice(0, 140),
          imageDataUrl: v.imageDataUrl,
        }));
      if (stills.length) payload.visualEvidence = stills;
    }
    const report = saveAnalysisReport({
      matchId: id,
      jobId: job.id,
      ownerId: user.id,
      reportType: body.reportType,
      targetPlayerId: body.targetPlayerId || null,
      payload,
    });
    return NextResponse.json({ report }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر إنشاء التقرير." },
      { status: 400 }
    );
  }
}
