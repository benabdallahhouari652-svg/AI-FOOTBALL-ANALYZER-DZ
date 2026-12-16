import { NextRequest, NextResponse } from "next/server";
import {
  LOGGED_OUT_COOKIE_NAME,
  registerLocalUser,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/auth";
import { getAppAuthMode } from "@/lib/env";

export async function POST(req: NextRequest) {
  if (getAppAuthMode() === "supabase") {
    return NextResponse.json(
      { error: "استخدم تسجيل Supabase في الوضع السحابي." },
      { status: 400 }
    );
  }

  try {
    const body = (await req.json()) as {
      email?: string;
      password?: string;
      fullName?: string;
      clubName?: string;
    };

    const email = (body.email || "").trim();
    const password = body.password || "";
    const fullName = (body.fullName || "").trim();

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "البريد الإلكتروني غير صالح." }, { status: 400 });
    }
    if (password.length < 6) {
      return NextResponse.json(
        { error: "كلمة المرور يجب أن تكون 6 أحرف على الأقل." },
        { status: 400 }
      );
    }
    if (!fullName) {
      return NextResponse.json({ error: "اسم المدرب أو المحلل مطلوب." }, { status: 400 });
    }

    const user = registerLocalUser({
      email,
      password,
      fullName,
      clubName: body.clubName,
    });

    const res = NextResponse.json({ user }, { status: 201 });
    res.cookies.set(SESSION_COOKIE_NAME, signSessionToken(user.id), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    res.cookies.delete(LOGGED_OUT_COOKIE_NAME);
    return res;
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر إنشاء الحساب.";
    const status = message.includes("مسجل مسبقاً") ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
