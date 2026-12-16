import { NextResponse } from "next/server";
import {
  ensureDefaultLocalCoach,
  LOGGED_OUT_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/auth";
import { getAppAuthMode } from "@/lib/env";

export async function POST() {
  if (getAppAuthMode() === "supabase") {
    return NextResponse.json(
      { error: "غير متاح في وضع Supabase." },
      { status: 400 }
    );
  }

  const user = ensureDefaultLocalCoach();
  const res = NextResponse.json({ user });
  res.cookies.set(SESSION_COOKIE_NAME, signSessionToken(user.id), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  res.cookies.delete(LOGGED_OUT_COOKIE_NAME);
  return res;
}
