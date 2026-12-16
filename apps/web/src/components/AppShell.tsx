"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  FileText,
  Film,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Settings,
  Shield,
  Target,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { getDictionary } from "@/lib/i18n";
import type { SystemHealth, UserProfile } from "@/lib/types";

interface AppShellProps {
  user: UserProfile;
  health: SystemHealth;
  children: React.ReactNode;
}

export function AppShell({ user, health, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const dict = getDictionary(user.preferredLocale);

  const navItems = [
    { href: "/", label: dict.nav.dashboard, icon: LayoutDashboard },
    { href: "/matches/new", label: dict.nav.newMatch, icon: PlusCircle },
    { href: "/matches", label: dict.nav.myMatches, icon: Film },
    { href: "/analysis/team", label: dict.nav.teamAnalysis, icon: Users },
    { href: "/analysis/players", label: dict.nav.playerAnalysis, icon: UserCheck },
    { href: "/analysis/goalkeepers", label: dict.nav.goalkeeperAnalysis, icon: Shield },
    { href: "/analysis/tactical", label: dict.nav.tacticalAnalysis, icon: Target },
    { href: "/reports", label: dict.nav.reports, icon: FileText },
    { href: "/settings", label: dict.nav.settings, icon: Settings },
  ];

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  function isActive(href: string): boolean {
    if (href === "/") return pathname === "/";
    if (href === "/matches") {
      return pathname === "/matches" || (pathname.startsWith("/matches/") && pathname !== "/matches/new");
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  const sidebarContent = (
    <div className="flex h-full flex-col bg-obsidian-900/95 border-e border-emerald-500/15 backdrop-blur-md">
      {/* Brand Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-5 border-b border-slate-800/80">
        <Link href="/" className="flex items-center gap-3" onClick={() => setMobileOpen(false)}>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-950/60">
            <Activity className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-extrabold tracking-wide text-white truncate">
              {dict.brandName}
            </p>
            <p className="text-xs text-emerald-400 truncate">{dict.brandSubtitle}</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Stage Pill */}
      <div className="px-5 pt-4 pb-2">
        <div className="flex items-center justify-between rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs">
          <span className="font-semibold text-emerald-300">{dict.stageBadge}</span>
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                active
                  ? "bg-emerald-500 text-slate-950 font-bold shadow-md shadow-emerald-950/50"
                  : "text-slate-300 hover:bg-obsidian-800 hover:text-white"
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? "text-slate-950" : "text-emerald-400"}`} />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* System Status & User Footer */}
      <div className="border-t border-slate-800/80 p-4 space-y-3">
        <div className="rounded-xl bg-obsidian-950/80 border border-slate-800 p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">قاعدة البيانات:</span>
            <span className="font-semibold text-emerald-400">
              {health.storageMode === "supabase" ? "Supabase" : "SQLite محلي"}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">خدمة الفيديو (FastAPI):</span>
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                health.videoServiceOnline ? "text-emerald-400" : "text-amber-400"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  health.videoServiceOnline ? "bg-emerald-400" : "bg-amber-400"
                }`}
              />
              {health.videoServiceOnline ? "متصل" : "غير مشغّل"}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl bg-obsidian-800/70 px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">{user.fullName}</p>
            <p className="text-xs text-slate-400 truncate">
              {user.clubName || user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            title={dict.common.signOut}
            className="rounded-lg p-2 text-slate-400 hover:bg-rose-500/15 hover:text-rose-400 transition-colors"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-obsidian-950 text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-72 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-800/80 bg-obsidian-950/85 px-4 sm:px-8 py-3.5 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-xl border border-slate-700 bg-obsidian-900 p-2 text-slate-200 hover:border-emerald-500"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-white">
                {navItems.find((item) => isActive(item.href))?.label || dict.brandName}
              </h1>
              <p className="text-xs text-slate-400 hidden sm:block">
                نظام تحليل فيديو كرة القدم بالذكاء الاصطناعي — مبادئ المصداقية وعدم اختراع البيانات
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/matches/new"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-3.5 py-2 text-xs sm:text-sm transition-colors shadow-lg shadow-emerald-950/40"
            >
              <PlusCircle className="h-4 w-4" />
              <span>{dict.nav.newMatch}</span>
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
