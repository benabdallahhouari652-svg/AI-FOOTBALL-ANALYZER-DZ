import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { deletePlayer } from "@/lib/repository";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  const { id } = await context.params;
  const ok = deletePlayer(id, user.id);
  if (!ok) {
    return NextResponse.json({ error: "اللاعب غير موجود." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
