import React from "react";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { SettingsClient } from "@/components/SettingsClient";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  return withAuthenticatedShell(({ user, health }) => (
    <SettingsClient user={user} health={health} />
  ));
}
