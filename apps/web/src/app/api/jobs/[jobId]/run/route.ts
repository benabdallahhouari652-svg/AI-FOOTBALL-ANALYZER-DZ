import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { startStage2TrackingForJob } from "@/lib/repository";
import type { TrackerEngine } from "@/lib/types";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const { jobId } = await context.params;
    const body = (await req.json().catch(() => ({}))) as {
      trackerEngine?: TrackerEngine;
      sampleFps?: number;
    };

    const trackerEngine: TrackerEngine =
      body.trackerEngine === "botsort" ? "botsort" : "bytetrack";
    const sampleFps =
      typeof body.sampleFps === "number" && body.sampleFps >= 0.5 && body.sampleFps <= 10
        ? body.sampleFps
        : 2.0;

    const job = await startStage2TrackingForJob({
      ownerId: user.id,
      jobId,
      trackerEngine,
      sampleFps,
    });
    return NextResponse.json({ job });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر تشغيل معالجة الفيديو." },
      { status: 400 }
    );
  }
}
