import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, updateLocalUserProfile } from "@/lib/auth";
import type { Locale } from "@/lib/types";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }
  return NextResponse.json({ user });
}

export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "غير مصرح." }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      fullName?: string;
      clubName?: string;
      preferredLocale?: Locale;
    };

    const locale =
      body.preferredLocale === "ar" ||
      body.preferredLocale === "fr" ||
      body.preferredLocale === "en"
        ? body.preferredLocale
        : undefined;

    if (user.authMode === "local") {
      const updated = updateLocalUserProfile(user.id, {
        fullName: body.fullName,
        clubName: body.clubName,
        preferredLocale: locale,
      });
      return NextResponse.json({ user: updated });
    }

    return NextResponse.json(
      { error: "تحديث ملف Supabase يتم عبر عميل Supabase." },
      { status: 400 }
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "تعذر تحديث الملف الشخصي." },
      { status: 400 }
    );
  }
}
