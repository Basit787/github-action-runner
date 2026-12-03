"use client";

import { ArrowLeft01Icon, LinkSquare02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useMemo, useState } from "react";
import { LastRealRun } from "@/components/last-real-run";
import { ScrollList } from "@/components/scroll-list";
import { LogSkeleton, StepsSkeleton } from "@/components/skeletons";
import { STATE_LABEL, StatusIcon, toRunState } from "@/components/status-icon";
import { StepLogDialog } from "@/components/step-log-dialog";
import { StepsList, stepStateOf } from "@/components/steps-loader";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkflowGraph } from "@/components/workflow-graph";
import { createReplay } from "@/lib/replay";
import { createSimulation, missingCredentials } from "@/lib/simulate";
import type { RunJob, RunStatus, Workflow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLastRealRun } from "@/queries/repos";
import { useJobLog, useLiveRun, useRealRun } from "@/queries/runs";
import { type SessionRun, useRunnerStore } from "@/stores/runner-store";

type Playback =
  | { kind: "loading" }
  // no token: GitHub's latest real run for this workflow, replayed with its real results
  | { kind: "replay"; real: RunStatus; at: (ms: number) => RunStatus }
  // the latest real run is still going on GitHub: show it as it is
  | { kind: "mirror"; real: RunStatus }
  // nothing real to show: YAML playback with no result
  | {
      kind: "yaml";
      at: (ms: number) => RunStatus;
      log: (jobId: number) => string;
    };

function usePlayback(run: SessionRun, workflow: Workflow) {
  const isSim = run.started.mode === "simulate";
  const last = useLastRealRun(run.repo, run.ref, run.file, isSim);
  const real = useRealRun(
    run.repo,
    isSim ? (last.data?.id ?? undefined) : undefined,
  );
  const realData = real.data;

  const playback = useMemo<Playback | null>(() => {
    if (!isSim) return null;
    if (last.isPending || (last.data && real.isPending))
      return { kind: "loading" };
    if (realData && realData.status === "completed") {
      return { kind: "replay", real: realData, at: createReplay(realData).at };
    }
    if (realData) return { kind: "mirror", real: realData };
    const sim = createSimulation(workflow, run.started.provided);
    return { kind: "yaml", at: sim.at, log: sim.log };
  }, [
    isSim,
    last.isPending,
    last.data,
    real.isPending,
    realData,
    workflow,
    run.started.provided,
  ]);

  // playback starts when its data is ready; runs opened long after they began just show the end
  const [readyAt, setReadyAt] = useState<number | null>(null);
  const animated = playback && "at" in playback ? playback : null;
  useEffect(() => {
    if (animated && readyAt === null) setReadyAt(Date.now());
  }, [animated, readyAt]);
  const base =
    readyAt && readyAt - run.startedAt < 60_000 ? readyAt : run.startedAt;

  const [status, setStatus] = useState<RunStatus | undefined>();
  useEffect(() => {
    if (!animated) return;
    const tick = () => {
      const next = animated.at(Date.now() - base);
      setStatus(next);
      return next.status === "completed";
    };
    if (tick()) return;
    const timer = setInterval(() => {
      if (tick()) clearInterval(timer);
    }, 300);
    return () => clearInterval(timer);
  }, [animated, base]);

  return {
    playback,
    lastRun: last.data,
    error: last.error ?? real.error,
    status:
      playback?.kind === "mirror"
        ? playback.real
        : animated
          ? status
          : undefined,
  };
}

function useElapsed(since: number, running: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [running]);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function JobLog({
  run,
  runId,
  job,
  simulatedLog,
}: {
  run: SessionRun;
  runId: number;
  job: RunJob;
  simulatedLog?: string;
}) {
  const authed = useRunnerStore((s) => Boolean(s.token));
  const finished = job.status === "completed";
  const log = useJobLog(
    run.repo,
    runId,
    job.id,
    authed && !simulatedLog && finished,
  );
  const text =
    simulatedLog ??
    log.data ??
    (!authed && finished
      ? "GitHub only shares job logs with a token. Open this job on GitHub to read its log, or add a token in Settings."
      : undefined);
  return (
    <div className="overflow-hidden rounded-lg border bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 text-[11px] text-zinc-400">
        <span>Log</span>
        {job.htmlUrl && (
          <a
            className="hover:text-zinc-200"
            href={job.htmlUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open on GitHub
          </a>
        )}
      </div>
      {!text && finished && log.isLoading ? (
        <LogSkeleton />
      ) : (
        <pre className="max-h-[420px] overflow-auto p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-200">
          {text ??
            (!finished
              ? "GitHub publishes the log when the job finishes."
              : (log.error?.message ?? "No log."))}
        </pre>
      )}
    </div>
  );
}

export function RunView({
  run,
  workflow,
}: {
  run: SessionRun;
  workflow: Workflow;
}) {
  const openRun = useRunnerStore((s) => s.openRun);
  const fromBatch = useRunnerStore((s) => s.batchOpen);
  const pending = useRunnerStore((s) =>
    s.pendingCleanups.some((p) => p.runId === run.started.runId),
  );
  const simulated = usePlayback(run, workflow);
  const missingSecrets = [
    ...new Set(workflow.jobs.flatMap((j) => missingCredentials(j.secrets))),
  ];
  const live = useLiveRun(run);
  const status = simulated.playback ? simulated.status : live.data;
  const state = status
    ? toRunState(status.status, status.conclusion)
    : "queued";
  const elapsed = useElapsed(
    run.startedAt,
    state === "running" || state === "queued",
  );
  const [selectedJob, setSelectedJob] = useState<number | null>(null);
  const [openStep, setOpenStep] = useState<number | null>(null);

  const jobs = status?.jobs ?? [];
  const job = jobs.find((j) => j.id === selectedJob) ?? jobs[0];
  const graphSelected = workflow.jobs.find(
    (j) =>
      job &&
      (job.name === j.name ||
        job.name === j.id ||
        job.name.startsWith(`${j.name} (`)),
  )?.id;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => openRun(null)}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={14} />{" "}
            {fromBatch ? "Run all workflows" : workflow.name}
          </button>
          <div className="flex items-center gap-2">
            <StatusIcon state={state} size={22} />
            <h2 className="text-lg font-semibold">
              {run.workflowName}
              {run.started.runId ? (
                <span className="text-muted-foreground">
                  {" "}
                  #{run.started.runId}
                </span>
              ) : null}
            </h2>
            <Badge
              variant={
                run.started.mode === "simulate" ? "secondary" : "outline"
              }
            >
              {run.started.mode === "simulate"
                ? "Simulated"
                : run.started.mode === "rerun"
                  ? `Re-run · attempt ${run.started.attempt}`
                  : "workflow_dispatch"}
            </Badge>
          </div>
        </div>
        {run.started.htmlUrl && (
          <a
            className={buttonVariants({ variant: "outline", size: "sm" })}
            href={run.started.htmlUrl}
            target="_blank"
            rel="noreferrer"
          >
            <HugeiconsIcon
              icon={LinkSquare02Icon}
              size={14}
              data-icon="inline-start"
            />
            View on GitHub
          </a>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Status", value: STATE_LABEL[state] },
          { label: "Duration", value: elapsed },
          { label: "Branch", value: run.ref },
          {
            label: "Temporary values",
            value:
              run.started.mode === "simulate"
                ? "None (simulated)"
                : run.started.created.length === 0
                  ? "None"
                  : pending
                    ? `${run.started.created.length} until finished`
                    : "Deleted",
          },
        ].map((item) => (
          <div key={item.label} className="rounded-lg border bg-card px-3 py-2">
            <p className="text-[11px] text-muted-foreground">{item.label}</p>
            <p className="truncate text-sm font-medium">{item.value}</p>
          </div>
        ))}
      </div>

      {simulated.playback && simulated.playback.kind !== "yaml" && (
        <p className="rounded-lg border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-xs text-sky-900 dark:text-sky-200">
          {simulated.playback.kind === "loading"
            ? "Loading the latest real run of this workflow from GitHub…"
            : simulated.playback.kind === "mirror"
              ? `GitHub run #${simulated.playback.real.id} is still running there; this view follows it live.`
              : `Replaying GitHub run #${simulated.playback.real.id}: every job and step result below is the real one from GitHub.`}
        </p>
      )}
      {simulated.playback?.kind === "yaml" && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          {missingSecrets.length
            ? `No credentials found to run: this workflow needs ${missingSecrets.join(", ")}, which only GitHub can read, and it has never run on this branch. Jobs that need them are marked; nothing is shown as passed.`
            : "This workflow has never run on GitHub for this branch, so there is no real result to show. This is a playback of the workflow file only; nothing ran and it can't tell you whether the workflow passes."}
        </p>
      )}
      {simulated.error && (
        <p className="text-xs text-destructive">{simulated.error.message}</p>
      )}
      {run.started.mode === "simulate" && (
        <LastRealRun
          repo={run.repo}
          ref={run.ref}
          file={run.file}
          className="self-start"
        />
      )}
      {live.error && (
        <p className="text-xs text-destructive">{live.error.message}</p>
      )}

      <WorkflowGraph
        workflow={workflow}
        runJobs={jobs}
        selectedJob={graphSelected}
        onSelectJob={(id) => {
          const node = workflow.jobs.find((j) => j.id === id);
          const match = jobs.find(
            (j) =>
              node &&
              (j.name === node.name ||
                j.name === node.id ||
                j.name.startsWith(`${node.name} (`)),
          );
          if (match) setSelectedJob(match.id);
        }}
      />

      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <aside className="flex flex-col gap-1">
          <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Jobs
          </p>
          {!status &&
            ["a", "b", "c"].map((k) => (
              <Skeleton key={k} className="h-8 w-full" />
            ))}
          <ScrollList
            active={Math.max(
              0,
              jobs.findIndex((j) => j.id === job?.id),
            )}
          >
            {jobs.map((j) => (
              <button
                key={j.id}
                type="button"
                onClick={() => setSelectedJob(j.id)}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted",
                  job?.id === j.id && "bg-muted font-medium",
                )}
              >
                <StatusIcon
                  state={toRunState(j.status, j.conclusion)}
                  size={14}
                />
                <span className="truncate">{j.name}</span>
              </button>
            ))}
          </ScrollList>
          {status && jobs.length === 0 && (
            <p className="px-2 text-xs text-muted-foreground">
              Waiting for GitHub to pick up the jobs…
            </p>
          )}
        </aside>

        <section className="flex min-w-0 flex-col gap-3">
          {job ? (
            <>
              <div className="flex items-center gap-2">
                <StatusIcon
                  state={toRunState(job.status, job.conclusion)}
                  size={16}
                />
                <h3 className="text-sm font-semibold">{job.name}</h3>
              </div>
              <StepsList
                steps={job.steps.map((step) => ({
                  text: step.name,
                  state: stepStateOf(step.status, step.conclusion),
                }))}
                onSelect={(index) =>
                  setOpenStep(job.steps[index]?.number ?? null)
                }
              />
              <StepLogDialog
                repo={run.repo}
                runId={
                  simulated.playback && "real" in simulated.playback
                    ? simulated.playback.real.id
                    : run.started.runId
                }
                job={job}
                step={job.steps.find((s) => s.number === openStep) ?? null}
                simulatedLog={
                  simulated.playback?.kind === "yaml"
                    ? simulated.playback.log(job.id)
                    : undefined
                }
                onClose={() => setOpenStep(null)}
              />
              <JobLog
                key={job.id}
                run={run}
                job={job}
                runId={
                  simulated.playback && "real" in simulated.playback
                    ? simulated.playback.real.id
                    : run.started.runId
                }
                simulatedLog={
                  simulated.playback?.kind === "yaml"
                    ? simulated.playback.log(job.id)
                    : undefined
                }
              />
            </>
          ) : (
            <StepsSkeleton />
          )}
        </section>
      </div>
    </div>
  );
}
