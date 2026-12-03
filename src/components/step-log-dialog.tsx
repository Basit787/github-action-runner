"use client";

import { LogSkeleton } from "@/components/skeletons";
import { StepIcon, stepStateOf } from "@/components/steps-loader";
import { buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { RunJob, RunStep } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useJobAnnotations, useJobLog } from "@/queries/runs";
import { useRunnerStore } from "@/stores/runner-store";

const STAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?Z ?/;

// job logs have no step markers that match step names; each line's timestamp places it inside a step's time window
function stepLines(log: string, step: RunStep): string[] {
  const lines = log.split(/\r?\n/);
  if (!step.startedAt || !step.completedAt) return lines;
  const from = Date.parse(step.startedAt);
  // step times are whole seconds; line times have fractions
  const to = Date.parse(step.completedAt) + 1_000;
  const picked = lines.filter((line) => {
    const match = STAMP.exec(line);
    if (!match) return false;
    const at = Date.parse(`${match[1]}Z`);
    return at >= from && at < to;
  });
  return picked.length ? picked : lines;
}

function LogLine({ line, number }: { line: string; number: number }) {
  const text = line.replace(STAMP, "");
  const error = text.startsWith("##[error]");
  const warning = text.startsWith("##[warning]");
  const group = text.startsWith("##[group]");
  const shown = text.replace(
    /^##\[(error|warning|group|endgroup|debug|notice)\]/,
    "",
  );
  if (text.startsWith("##[endgroup]")) return null;
  return (
    <div
      className={cn(
        "flex gap-3 px-3",
        error && "bg-red-500/15 text-red-300",
        warning && "bg-amber-500/10 text-amber-200",
        group && "font-semibold text-zinc-100",
      )}
    >
      <span className="w-8 shrink-0 text-right text-zinc-600 select-none">
        {number}
      </span>
      <span className="min-w-0 whitespace-pre-wrap break-words">
        {error && "Error: "}
        {shown || " "}
      </span>
    </div>
  );
}

export function StepLogDialog({
  repo,
  runId,
  job,
  step,
  simulatedLog,
  onClose,
}: {
  repo: string;
  runId: number;
  job: RunJob;
  step: RunStep | null;
  simulatedLog?: string;
  onClose: () => void;
}) {
  const authed = useRunnerStore((s) => Boolean(s.token));
  const real = !simulatedLog && runId > 0;
  const failed = step
    ? stepStateOf(step.status, step.conclusion) === "failed"
    : false;
  const annotations = useJobAnnotations(
    repo,
    runId,
    job.id,
    Boolean(step) && real && job.conclusion === "failure",
  );
  const log = useJobLog(repo, runId, job.id, Boolean(step) && real && authed);
  const lines = simulatedLog
    ? simulatedLog.split("\n")
    : log.data && step
      ? stepLines(log.data, step)
      : null;
  const problems = (annotations.data ?? []).filter(
    (a) => a.level === "failure" || a.level === "warning",
  );
  const stepUrl =
    step && job.htmlUrl ? `${job.htmlUrl}#step:${step.number}:1` : job.htmlUrl;

  return (
    <Dialog open={Boolean(step)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="dark flex max-h-[88vh] flex-col gap-0 overflow-hidden border-zinc-800 bg-zinc-950 p-0 text-zinc-100 sm:max-w-3xl">
        {step && (
          <>
            <DialogHeader className="border-b border-zinc-800 px-5 py-4">
              <DialogTitle className="flex items-center gap-2 text-base">
                <StepIcon state={stepStateOf(step.status, step.conclusion)} />
                <span className={cn("truncate", failed && "text-red-400")}>
                  {step.name}
                </span>
              </DialogTitle>
              <DialogDescription className="flex items-center justify-between gap-3 text-xs text-zinc-400">
                <span className="truncate">
                  {job.name} · step {step.number}
                  {step.conclusion ? ` · ${step.conclusion}` : ""}
                </span>
                {stepUrl && (
                  <a
                    href={stepUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 hover:text-zinc-100"
                  >
                    Open on GitHub ↗
                  </a>
                )}
              </DialogDescription>
            </DialogHeader>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
              {real && job.conclusion === "failure" && (
                <section className="flex flex-col gap-2">
                  <h4 className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                    Why the job failed
                  </h4>
                  {annotations.isLoading && (
                    <div className="flex flex-col gap-2">
                      <Skeleton className="h-14 w-full bg-zinc-800" />
                      <Skeleton className="h-14 w-full bg-zinc-800" />
                    </div>
                  )}
                  {annotations.error && (
                    <p className="text-xs text-red-400">
                      {annotations.error.message}
                    </p>
                  )}
                  {annotations.data && problems.length === 0 && (
                    <p className="text-xs text-zinc-500">
                      GitHub recorded no error messages for this job.
                    </p>
                  )}
                  <ul className="flex flex-col gap-2">
                    {problems.map((a, i) => (
                      <li
                        key={`${i}-${a.path}-${a.line}`}
                        className={cn(
                          "rounded-md border px-3 py-2 text-xs",
                          a.level === "failure"
                            ? "border-red-500/30 bg-red-500/10"
                            : "border-amber-500/30 bg-amber-500/10",
                        )}
                      >
                        {a.title && (
                          <p className="font-medium text-zinc-100">{a.title}</p>
                        )}
                        <pre className="font-mono text-[11px] whitespace-pre-wrap text-red-200">
                          {a.message}
                        </pre>
                        {a.path && a.url && (
                          <a
                            href={a.url}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 inline-block font-mono text-[11px] text-zinc-400 hover:text-zinc-100"
                          >
                            {a.path}:{a.line}
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="flex min-h-0 flex-col gap-2">
                <h4 className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Step log
                </h4>
                {lines ? (
                  <div className="overflow-auto rounded-md border border-zinc-800 bg-black/40 py-2 font-mono text-[11px] leading-5 text-zinc-300">
                    {lines.map((line, i) => (
                      // log lines have no ids and never reorder
                      // biome-ignore lint/suspicious/noArrayIndexKey: static list
                      <LogLine key={i} line={line} number={i + 1} />
                    ))}
                  </div>
                ) : real && !authed ? (
                  <div className="flex flex-col items-start gap-2 rounded-md border border-zinc-800 px-3 py-3 text-xs text-zinc-400">
                    GitHub only shares the full log with a token. The errors
                    above come straight from GitHub; add a token in Settings for
                    the full step log here.
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        useRunnerStore.getState().setSettingsOpen(true);
                      }}
                      className={buttonVariants({
                        size: "sm",
                        variant: "outline",
                      })}
                    >
                      Add a token
                    </button>
                  </div>
                ) : log.isLoading ? (
                  <div className="rounded-md border border-zinc-800 bg-black/40">
                    <LogSkeleton />
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">
                    {log.error?.message ?? "No log for this step."}
                  </p>
                )}
              </section>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
