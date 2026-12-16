import React from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getSystemHealth } from "@/lib/repository";
import type { SystemHealth, UserProfile } from "@/lib/types";
import { AppShell } from "./AppShell";

export async function withAuthenticatedShell(
  render: (ctx: { user: UserProfile; health: SystemHealth }) => React.ReactNode
) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  const health = await getSystemHealth();
  return (
    <AppShell user={user} health={health}>
      {render({ user, health })}
    </AppShell>
  );
}
