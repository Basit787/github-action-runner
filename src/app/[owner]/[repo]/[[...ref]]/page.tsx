import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";

// /owner/repo and /owner/repo/tree/branch; the shell reads the repo from the URL
export default function RepoPage() {
  return (
    <Suspense>
      <AppShell />
    </Suspense>
  );
}
