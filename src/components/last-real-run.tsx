"use client";

import { StatusIcon, toRunState } from "@/components/status-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useLastRealRun } from "@/queries/repos";

function ago(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h ago`;
  return `${Math.round(minutes / 60 / 24)}d ago`;
}

export function LastRealRun({
  repo,
  ref,
  file,
  className,
}: {
  repo: string;
  ref: string;
  file: string;
  className?: string;
}) {
  const query = useLastRealRun(repo, ref, file);
  if (query.isPending) {
    return <Skeleton className={cn("h-5 w-64 rounded-full", className)} />;
  }
  if (query.isError) {
    return (
      <span className={cn("text-[11px] text-muted-foreground", className)}>
        Real result unavailable ({query.error.message.split(".")[0]})
      </span>
    );
  }
  const run = query.data;
  if (!run) {
    return (
      <span className={cn("text-[11px] text-muted-foreground", className)}>
        Never run on GitHub on this branch
      </span>
    );
  }
  const state = toRunState(run.status, run.conclusion);
  return (
    <a
      href={run.htmlUrl}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] hover:bg-muted",
        state === "failure" &&
          "border-red-500/40 text-red-700 dark:text-red-300",
        state === "success" &&
          "border-emerald-500/40 text-emerald-700 dark:text-emerald-300",
        className,
      )}
    >
      <StatusIcon state={state} size={12} />
      Last real run on GitHub: {run.conclusion ?? run.status} · {run.commit} ·{" "}
      {ago(run.createdAt)}
    </a>
  );
}
