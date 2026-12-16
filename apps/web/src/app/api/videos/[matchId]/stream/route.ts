import fs from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getMatchById } from "@/lib/repository";
import { resolveSafeVideoPath } from "@/lib/video-storage";

function nodeStreamToWebStream(nodeStream: fs.ReadStream): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on("data", (chunk: Buffer | string) => {
        const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
        controller.enqueue(new Uint8Array(bytes));
      });
      nodeStream.on("end", () => controller.close());
      nodeStream.on("error", (err) => controller.error(err));
    },
    cancel() {
      nodeStream.destroy();
    },
  });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ matchId: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const { matchId } = await context.params;
    const match = getMatchById(matchId, user.id);
    if (!match) {
      return NextResponse.json({ error: "المباراة غير موجودة." }, { status: 404 });
    }

    const filePath = resolveSafeVideoPath(match.videoStoragePath);
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: "ملف الفيديو غير موجود على الخادم." }, { status: 404 });
    }

    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const rangeHeader = req.headers.get("range");
    const contentType = match.videoMimeType || "video/mp4";

    if (rangeHeader) {
      const matchRange = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
      if (!matchRange) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }

      const start = Number(matchRange[1]);
      const requestedEnd = matchRange[2] ? Number(matchRange[2]) : totalSize - 1;
      const chunkCap = 4 * 1024 * 1024 - 1;
      const end = Math.min(requestedEnd, start + chunkCap, totalSize - 1);

      if (start >= totalSize || start > end) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${totalSize}` },
        });
      }

      const stream = fs.createReadStream(filePath, { start, end });
      return new NextResponse(nodeStreamToWebStream(stream), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${start}-${end}/${totalSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(end - start + 1),
          "Content-Type": contentType,
          "Cache-Control": "private, max-age=3600",
        },
      });
    }

    const stream = fs.createReadStream(filePath);
    return new NextResponse(nodeStreamToWebStream(stream), {
      status: 200,
      headers: {
        "Accept-Ranges": "bytes",
        "Content-Length": String(totalSize),
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "فشل بث الفيديو." },
      { status: 500 }
    );
  }
}
