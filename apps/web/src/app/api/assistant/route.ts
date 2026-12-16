import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { askAssistant } from "@/lib/assistant";
import {
  getMatchById,
  getTrackingResultForJob,
  listAnalysisReports,
  listPlayers,
} from "@/lib/repository";
import { formatTimeMMSS } from "@/lib/time";
import { ANALYSIS_TYPE_LABELS } from "@/lib/i18n";

/**
 * Stage 5: grounded assistant chat. Answers are produced only from the
 * tracking results, persisted reports, and roster of the requested job.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      matchId?: string;
      jobId?: string;
      question?: string;
    };
    const question = (body.question || "").trim();
    if (!body.matchId || question.length < 2) {
      return NextResponse.json(
        { error: "معرف المباراة والسؤال مطلوبان." },
        { status: 400 }
      );
    }

    const match = getMatchById(body.matchId, user.id);
    if (!match) {
      return NextResponse.json({ error: "المباراة غير موجودة." }, { status: 404 });
    }

    const job = body.jobId
      ? match.jobs.find((j) => j.id === body.jobId) || null
      : match.jobs.find((j) => j.status === "completed") || match.jobs[0] || null;

    const tracking = job ? getTrackingResultForJob(job.id, user.id) : null;
    const reports = job ? listAnalysisReports(user.id, match.id, job.id) : [];
    const report = reports[0]?.payload || null;
    const players = listPlayers(user.id, match.id);

    const response = await askAssistant(question, {
      match,
      windowLabel: job
        ? `${formatTimeMMSS(job.startTimeSec)} → ${formatTimeMMSS(job.endTimeSec)}`
        : "غير محدد",
      analysisTypeLabel: job
        ? ANALYSIS_TYPE_LABELS[job.analysisType] || job.analysisType
        : "غير محدد",
      tracking,
      report,
      players,
    });

    return NextResponse.json(response);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر معالجة السؤال." },
      { status: 400 }
    );
  }
}
