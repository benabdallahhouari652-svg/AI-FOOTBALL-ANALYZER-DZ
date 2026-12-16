import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createOrUpdatePlayer, listPlayers } from "@/lib/repository";
import type { TeamSide } from "@/lib/types";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const matchId = req.nextUrl.searchParams.get("matchId") || undefined;
  const players = listPlayers(user.id, matchId);
  return NextResponse.json({ players });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      id?: string;
      matchId?: string;
      teamSide?: TeamSide;
      playerName?: string;
      jerseyNumber?: number | null;
      position?: string;
    };

    if (!body.matchId) {
      return NextResponse.json({ error: "معرف المباراة مطلوب." }, { status: 400 });
    }

    const parsedNum =
      body.jerseyNumber === null || body.jerseyNumber === undefined || body.jerseyNumber === ("" as unknown)
        ? null
        : Number(body.jerseyNumber);

    const player = createOrUpdatePlayer({
      id: body.id,
      matchId: body.matchId,
      ownerId: user.id,
      teamSide: body.teamSide === "team_two" ? "team_two" : "team_one",
      playerName: body.playerName || "",
      jerseyNumber: parsedNum,
      position: body.position || "غير محدد",
    });

    return NextResponse.json({ player }, { status: body.id ? 200 : 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر حفظ بيانات اللاعب." },
      { status: 400 }
    );
  }
}
