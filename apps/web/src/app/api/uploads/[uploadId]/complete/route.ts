import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { finalizeUploadSession } from "@/lib/video-storage";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ uploadId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "يجب تسجيل الدخول أولاً." }, { status: 401 });
  }

  try {
    const { uploadId } = await context.params;
    const session = await finalizeUploadSession(uploadId, user.id);
    return NextResponse.json({ session });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "فشل تجميع أجزاء الفيديو." },
      { status: 400 }
    );
  }
}
