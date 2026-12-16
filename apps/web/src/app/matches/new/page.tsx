import React from "react";
import { NewMatchWizard } from "@/components/NewMatchWizard";
import { withAuthenticatedShell } from "@/components/ProtectedShell";

export const dynamic = "force-dynamic";

export default async function NewMatchPage() {
  return withAuthenticatedShell(() => <NewMatchWizard />);
}
