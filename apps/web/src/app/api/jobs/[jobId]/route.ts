import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { syncJobWithFastApi } from "@/lib/repository";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const { jobId } = await context.params;
    const data = await syncJobWithFastApi(jobId, user.id);
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر جلب حالة المهمة." },
      { status: 404 }
    );
  }
}
