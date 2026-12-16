import React from "react";
import { notFound } from "next/navigation";
import { MatchDetailClient } from "@/components/MatchDetailClient";
import { withAuthenticatedShell } from "@/components/ProtectedShell";
import { getMatchById, listPlayers } from "@/lib/repository";

export const dynamic = "force-dynamic";

export default async function MatchDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return withAuthenticatedShell(({ user }) => {
    const match = getMatchById(id, user.id);
    if (!match) {
      notFound();
    }
    const players = listPlayers(user.id, match.id);
    return <MatchDetailClient initialMatch={match} initialPlayers={players} />;
  });
}
