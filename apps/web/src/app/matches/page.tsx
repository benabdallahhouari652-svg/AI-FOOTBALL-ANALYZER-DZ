import React from "react";
import { MatchListClient } from "@/components/MatchListClient";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { listMatches } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function MatchesPage() {
  return withAuthenticatedShell(({ user }) => {
    const matches = listMatches(user.id);
    return <MatchListClient initialMatches={matches} />;
  });
}
