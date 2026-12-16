import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { createMatchWithInitialJob, listMatches } from "@/lib/repository";
import type { AnalysisType, TargetScope, TeamSide } from "@/lib/types";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const matches = listMatches(user.id);
  return NextResponse.json({ matches });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "يجب تسجيل الدخول أولاً." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      uploadId?: string;
      title?: string;
      competition?: string;
      matchDate?: string;
      notes?: string;
      teamOneName?: string;
      teamOneColor?: string;
      teamOneSecondaryColor?: string;
      teamTwoName?: string;
      teamTwoColor?: string;
      teamTwoSecondaryColor?: string;
      selectedTeam?: TeamSide;
      videoDurationSec?: number;
      startTimeSec?: number;
      endTimeSec?: number;
      analysisType?: AnalysisType;
      targetScope?: TargetScope;
      targetPlayerLabel?: string;
    };

    if (!body.uploadId) {
      return NextResponse.json({ error: "معرف رفع الفيديو مفقود." }, { status: 400 });
    }

    const match = await createMatchWithInitialJob({
      ownerId: user.id,
      uploadId: body.uploadId,
      title: body.title || "",
      competition: body.competition,
      matchDate: body.matchDate,
      notes: body.notes,
      teamOneName: body.teamOneName || "",
      teamOneColor: body.teamOneColor || "#10b981",
      teamOneSecondaryColor: body.teamOneSecondaryColor,
      teamTwoName: body.teamTwoName || "",
      teamTwoColor: body.teamTwoColor || "#ef4444",
      teamTwoSecondaryColor: body.teamTwoSecondaryColor,
      selectedTeam: body.selectedTeam === "team_two" ? "team_two" : "team_one",
      videoDurationSec: Number(body.videoDurationSec ?? 0),
      startTimeSec: Number(body.startTimeSec ?? 0),
      endTimeSec: Number(body.endTimeSec ?? 0),
      analysisType: body.analysisType || "comprehensive",
      targetScope: body.targetScope === "single_player" ? "single_player" : "all_players",
      targetPlayerLabel: body.targetPlayerLabel,
    });

    return NextResponse.json({ match }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "فشل حفظ المباراة." },
      { status: 400 }
    );
  }
}
