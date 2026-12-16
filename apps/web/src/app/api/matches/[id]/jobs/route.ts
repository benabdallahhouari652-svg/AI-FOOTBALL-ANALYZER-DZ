import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createAnalysisJobForMatch } from "@/lib/repository";
import type { AnalysisType, TargetScope, TeamSide } from "@/lib/types";

export async function POST(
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
      selectedTeam?: TeamSide;
      startTimeSec?: number;
      endTimeSec?: number;
      analysisType?: AnalysisType;
      targetScope?: TargetScope;
      targetPlayerId?: string | null;
      targetPlayerLabel?: string;
    };

    const job = await createAnalysisJobForMatch({
      ownerId: user.id,
      matchId: id,
      selectedTeam: body.selectedTeam === "team_two" ? "team_two" : "team_one",
      startTimeSec: Number(body.startTimeSec ?? 0),
      endTimeSec: Number(body.endTimeSec ?? 0),
      analysisType: body.analysisType || "comprehensive",
      targetScope: body.targetScope === "single_player" ? "single_player" : "all_players",
      targetPlayerId: body.targetPlayerId ?? null,
      targetPlayerLabel: body.targetPlayerLabel,
    });

    return NextResponse.json({ job }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر إنشاء مهمة التحليل." },
      { status: 400 }
    );
  }
}
