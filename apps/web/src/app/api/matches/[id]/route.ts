import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { deleteMatch, getMatchById } from "@/lib/repository";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const { id } = await context.params;
  const match = getMatchById(id, user.id);
  if (!match) {
    return NextResponse.json({ error: "المباراة غير موجودة." }, { status: 404 });
  }
  return NextResponse.json({ match });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const { id } = await context.params;
  const deleted = deleteMatch(id, user.id);
  if (!deleted) {
    return NextResponse.json({ error: "المباراة غير موجودة." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
