import type { Metadata } from "next";
import { Cairo } from "next/font/google";
import { getCurrentUser } from "@/lib/auth";
import { getDirection } from "@/lib/i18n";
import "./globals.css";

const cairo = Cairo({
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-cairo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AI FOOTBALL ANALYZER DZ | منصة التحليل الفني والتكتيكي",
  description:
    "منصة ذكية للتحليل الفني والتكتيكي لمباريات كرة القدم بالذكاء الاصطناعي والرؤية الحاسوبية.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUser();
  const locale = user?.preferredLocale || "ar";
  const dir = getDirection(locale);

  return (
    <html lang={locale} dir={dir} className={`${cairo.variable} dark`}>
      <body className="font-sans antialiased bg-obsidian-950 text-slate-100 pitch-grid-bg">
        {children}
      </body>
    </html>
  );
}
