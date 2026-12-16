import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getVideoServiceUrl } from "@/lib/env";
import { getJobById } from "@/lib/repository";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ jobId: string; filename: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const { jobId, filename } = await context.params;
  if (!/^[a-zA-Z0-9_.-]+\.jpg$/.test(filename)) {
    return NextResponse.json({ error: "اسم اللقطة غير صالح." }, { status: 400 });
  }

  const job = getJobById(jobId, user.id);
  if (!job || !job.externalJobId) {
    return NextResponse.json({ error: "المهمة أو اللقطة غير موجودة." }, { status: 404 });
  }

  const upstream = await fetch(
    `${getVideoServiceUrl()}/api/v1/jobs/${job.externalJobId}/frames/${filename}`,
    { cache: "force-cache" }
  );
  if (!upstream.ok) {
    return NextResponse.json({ error: "اللقطة غير متوفرة." }, { status: 404 });
  }

  const bytes = await upstream.arrayBuffer();
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=86400",
    },
  });
}
