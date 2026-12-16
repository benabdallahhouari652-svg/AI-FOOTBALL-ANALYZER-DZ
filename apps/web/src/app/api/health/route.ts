import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSystemHealth } from "@/lib/repository";

export async function GET() {
  try {
    const db = getDb();
    const row = db.prepare("SELECT 1 as ok").get();
    const health = await getSystemHealth();
    return NextResponse.json({
      ok: Boolean(row?.ok),
      ...health,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Health check failed",
      },
      { status: 500 }
    );
  }
}
