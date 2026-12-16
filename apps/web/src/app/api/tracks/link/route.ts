import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { linkTrackToPlayer, unlinkTrackFromPlayer } from "@/lib/repository";

/**
 * Stage 3: bind a Stage-2 tracking ID to a coach roster player (or unbind it).
 * Adopting an OCR jersey number marks the player as NOT coach-verified until
 * the coach confirms — manual correction always wins over OCR.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      action?: "link" | "unlink";
      jobId?: string;
      trackId?: number;
      playerId?: string;
      jerseyNumber?: number | null;
    };

    if (!body.playerId || typeof body.trackId !== "number") {
      return NextResponse.json(
        { error: "معرف اللاعب ومعرّف التتبع مطلوبان." },
        { status: 400 }
      );
    }

    if (body.action === "unlink") {
      const player = unlinkTrackFromPlayer({
        ownerId: user.id,
        playerId: body.playerId,
        trackId: body.trackId,
      });
      return NextResponse.json({ player });
    }

    if (!body.jobId) {
      return NextResponse.json({ error: "معرف مهمة التحليل مطلوب." }, { status: 400 });
    }

    const player = linkTrackToPlayer({
      ownerId: user.id,
      jobId: body.jobId,
      trackId: body.trackId,
      playerId: body.playerId,
      jerseyNumber:
        body.jerseyNumber === undefined || body.jerseyNumber === null
          ? undefined
          : body.jerseyNumber,
    });
    return NextResponse.json({ player });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر ربط المسار باللاعب." },
      { status: 400 }
    );
  }
}
