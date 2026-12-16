import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getVideoServiceUrl } from "@/lib/env";
import { getJobById, getMatchById, getTrackingResultForJob, listPlayers } from "@/lib/repository";
import { resolveSafeVideoPath } from "@/lib/video-storage";

/**
 * Stage 6 proxy: annotated-video export ("analyzed copy").
 *  POST            → start the render on FastAPI
 *  GET ?probe=1    → poll render status
 *  GET ?video=1    → stream the finished MP4
 * The original video file is never modified.
 */

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح." }, { status: 401 });

  try {
    const { jobId } = await context.params;
    const job = getJobById(jobId, user.id);
    if (!job) return NextResponse.json({ error: "المهمة غير موجودة." }, { status: 404 });
    const match = getMatchById(job.matchId, user.id);
    if (!match) return NextResponse.json({ error: "المباراة غير موجودة." }, { status: 404 });
    const tracking = getTrackingResultForJob(jobId, user.id);
    if (!tracking || !(tracking.frameSnapshots || []).length) {
      return NextResponse.json(
        { error: "لا توجد لقطات تتبّع — أعد تشغيل المعالجة (المرحلة 2) أولاً." },
        { status: 409 }
      );
    }

    // Coach-linked jersey numbers win over OCR in the rendered copy too.
    const jerseyOverrides: Record<string, number> = {};
    for (const p of listPlayers(user.id, match.id)) {
      if (p.jerseyNumber === null || p.jerseyNumber === undefined) continue;
      for (const tid of p.trackerIds || []) {
        jerseyOverrides[String(tid)] = p.jerseyNumber;
      }
    }

    const absVideoPath = resolveSafeVideoPath(match.videoStoragePath);
    const res = await fetch(
      `${getVideoServiceUrl()}/api/v1/jobs/${job.externalJobId || jobId}/render-annotated`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          video_path: absVideoPath,
          team_one_name: match.teamOneName,
          team_one_color: match.teamOneColor,
          team_two_name: match.teamTwoName,
          team_two_color: match.teamTwoColor,
          jersey_overrides: jerseyOverrides,
        }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || "تعذر بدء تصدير النسخة المعلّمة." },
        { status: res.status === 409 ? 409 : 400 }
      );
    }
    return NextResponse.json({ status: data.status || "running", progress: data.progress ?? 0 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر تصدير النسخة المعلّمة." },
      { status: 400 }
    );
  }
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "غير مصرح." }, { status: 401 });

  const { jobId } = await context.params;
  const job = getJobById(jobId, user.id);
  if (!job) return NextResponse.json({ error: "المهمة غير موجودة." }, { status: 404 });
  const externalId = job.externalJobId || jobId;
  const baseUrl = getVideoServiceUrl();

  try {
    if (req.nextUrl.searchParams.get("video") === "1") {
      const upstream = await fetch(`${baseUrl}/api/v1/jobs/${externalId}/annotated/video`);
      if (!upstream.ok || !upstream.body) {
        return NextResponse.json({ error: "النسخة المعلّمة غير جاهزة بعد." }, { status: 409 });
      }
      return new Response(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": "video/mp4",
          "Content-Disposition": `inline; filename="analyzed_${jobId}.mp4"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const upstream = await fetch(`${baseUrl}/api/v1/jobs/${externalId}/annotated`);
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return NextResponse.json({ status: "idle" });
    }
    return NextResponse.json({
      status: data.status,
      progress: data.progress ?? 0,
      error: data.error ?? null,
      videoUrl:
        data.status === "ready" ? `/api/jobs/${jobId}/render?video=1` : null,
    });
  } catch {
    return NextResponse.json({ status: "idle" });
  }
}
