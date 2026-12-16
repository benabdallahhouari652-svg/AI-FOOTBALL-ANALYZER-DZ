import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { saveUploadChunk } from "@/lib/video-storage";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ uploadId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "يجب تسجيل الدخول أولاً." }, { status: 401 });
  }

  try {
    const { uploadId } = await context.params;
    const indexParam = req.nextUrl.searchParams.get("index");
    const chunkIndex = Number(indexParam);

    if (indexParam === null || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
      return NextResponse.json({ error: "معامل index غير صالح." }, { status: 400 });
    }

    const arrayBuffer = await req.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const session = saveUploadChunk({
      uploadId,
      ownerId: user.id,
      chunkIndex,
      data: buffer,
    });

    return NextResponse.json({
      uploadId: session.id,
      receivedCount: session.receivedChunks.length,
      totalChunks: session.totalChunks,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "فشل حفظ الجزء المرفوع." },
      { status: 400 }
    );
  }
}
