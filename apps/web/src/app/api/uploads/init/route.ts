import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { initUploadSession } from "@/lib/video-storage";

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "يجب تسجيل الدخول أولاً." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      filename?: string;
      mimeType?: string;
      totalSizeBytes?: number;
      chunkSizeBytes?: number;
    };

    if (!body.filename || typeof body.totalSizeBytes !== "number") {
      return NextResponse.json(
        { error: "اسم الملف وحجمه مطلوبان لبدء الرفع المجزأ." },
        { status: 400 }
      );
    }

    const session = initUploadSession({
      ownerId: user.id,
      filename: body.filename,
      mimeType: body.mimeType || "application/octet-stream",
      totalSizeBytes: body.totalSizeBytes,
      chunkSizeBytes: body.chunkSizeBytes,
    });

    return NextResponse.json({ session }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر تهيئة الرفع." },
      { status: 400 }
    );
  }
}
