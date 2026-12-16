import { NextRequest, NextResponse } from "next/server";
import {
  authenticateLocalUser,
  LOGGED_OUT_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/auth";
import { getAppAuthMode } from "@/lib/env";

export async function POST(req: NextRequest) {
  if (getAppAuthMode() === "supabase") {
    return NextResponse.json(
      { error: "استخدم مصادقة Supabase في الوضع السحابي." },
      { status: 400 }
    );
  }

  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const email = (body.email || "").trim();
    const password = body.password || "";

    if (!email || !password) {
      return NextResponse.json(
        { error: "البريد الإلكتروني وكلمة المرور مطلوبان." },
        { status: 400 }
      );
    }

    const user = authenticateLocalUser(email, password);
    if (!user) {
      return NextResponse.json(
        { error: "بيانات الدخول غير صحيحة." },
        { status: 401 }
      );
    }

    const res = NextResponse.json({ user });
    res.cookies.set(SESSION_COOKIE_NAME, signSessionToken(user.id), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    res.cookies.delete(LOGGED_OUT_COOKIE_NAME);
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "فشل تسجيل الدخول." },
      { status: 500 }
    );
  }
}
