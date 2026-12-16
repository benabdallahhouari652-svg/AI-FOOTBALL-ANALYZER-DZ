import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { updatePlayerDetails } from "@/lib/repository";
import type { TeamSide } from "@/lib/types";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      teamSide?: TeamSide;
      playerName?: string;
      jerseyNumber?: number | null;
      position?: string;
      verifiedByCoach?: boolean;
    };

    const player = updatePlayerDetails({
      id,
      ownerId: user.id,
      teamSide: body.teamSide,
      playerName: body.playerName,
      jerseyNumber: body.jerseyNumber,
      position: body.position,
      verifiedByCoach: body.verifiedByCoach,
    });
    return NextResponse.json({ player });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر تحديث بيانات اللاعب." },
      { status: 400 }
    );
  }
}
