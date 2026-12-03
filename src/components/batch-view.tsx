"use client";

import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CancelCircleIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { ScrollList } from "@/components/scroll-list";
import { StepsSkeleton } from "@/components/skeletons";
import { type RunState, StatusIcon } from "@/components/status-icon";
import { StepsList, stepStateOf } from "@/components/steps-loader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlowingEffect } from "@/components/ui/glowing-effect";
import { WorkflowGraph } from "@/components/workflow-graph";
import { cancelRunAll } from "@/lib/run-all";
import type { RunJob, Workflow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLastRealRun } from "@/queries/repos";
import { useLiveRun, useRealRun } from "@/queries/runs";
import {
  type Batch,
  type BatchItem,
  type BatchItemState,
  useRunnerStore,
} from "@/stores/runner-store";

const STATE: Record<
  BatchItemState,
  { icon: RunState; label: string; tone: string }
> = {
  pending: { icon: "idle", label: "Waiting", tone: "text-muted-foreground" },
  starting: {
    icon: "running",
    label: "Starting",
    tone: "text-amber-600 dark:text-amber-400",
  },
  running: {
    icon: "running",
    label: "Running",
    tone: "text-amber-600 dark:text-amber-400",
  },
  success: {
    icon: "success",
    label: "Completed",
    tone: "text-emerald-600 dark:text-emerald-400",
  },
  failure: {
    icon: "failure",
    label: "Failed",
    tone: "text-red-600 dark:text-red-400",
  },
  skipped: { icon: "skipped", label: "Skipped", tone: "text-muted-foreground" },
  simulated: {
    icon: "simulated",
    label: "Simulated (not executed)",
    tone: "text-sky-600 dark:text-sky-400",
  },
  no_credentials: {
    icon: "no_credentials",
    label: "No credentials found to run",
    tone: "text-amber-600 dark:text-amber-400",
  },
  cancelled: {
    icon: "skipped",
    label: "Cancelled",
    tone: "text-muted-foreground",
  },
};

function duration(from?: number, to?: number): string {
  if (!from) return "";
  const seconds = Math.max(0, Math.round(((to ?? Date.now()) - from) / 1000));
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

// re-render once a second while something is running, for live durations
function useTicker(active: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((t) => t + 1), 1_000);
    return () => clearInterval(timer);
  }, [active]);
}

function SummaryCards({ batch }: { batch: Batch }) {
  const count = (states: BatchItemState[]) =>
    batch.items.filter((i) => states.includes(i.state)).length;
  const cards = [
    { label: "Total workflows", value: batch.items.length, tone: "" },
    {
      label: "Completed",
      value: count(["success"]),
      tone: "text-emerald-600 dark:text-emerald-400",
    },
    {
      label: "Running",
      value: count(["starting", "running"]),
      tone: "text-amber-600 dark:text-amber-400",
    },
    {
      label: "Failed",
      value: count(["failure"]),
      tone: "text-red-600 dark:text-red-400",
    },
    {
      label: "No credentials",
      value: count(["no_credentials"]),
      tone: "text-amber-600 dark:text-amber-400",
    },
    {
      label: "Not run",
      value: count(["skipped", "cancelled", "simulated"]),
      tone: "text-muted-foreground",
    },
  ];
  const finished = count([
    "success",
    "failure",
    "skipped",
    "simulated",
    "no_credentials",
    "cancelled",
  ]);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((card) => (
          <div
            key={card.label}
            className="relative rounded-xl border bg-card px-4 py-3"
          >
            <GlowingEffect
              spread={36}
              glow
              proximity={56}
              inactiveZone={0.01}
              borderWidth={2}
              disabled={false}
            />
            <p className="text-[11px] text-muted-foreground">{card.label}</p>
            <motion.p
              key={card.value}
              initial={{ y: -6, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              className={cn("text-2xl font-semibold tabular-nums", card.tone)}
            >
              {card.value}
            </motion.p>
          </div>
        ))}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <motion.div
          className={cn(
            "h-full rounded-full",
            batch.items.some((i) => i.state === "failure")
              ? "bg-red-500"
              : batch.items.some((i) => i.state === "no_credentials")
                ? "bg-amber-500"
                : "bg-emerald-500",
          )}
          animate={{
            width: `${(finished / Math.max(1, batch.items.length)) * 100}%`,
          }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </div>
    </div>
  );
}

// a batch item as GitHub's run/conclusion pair, so the run page's graph can draw it
const ITEM_RUN: Record<
  BatchItemState,
  { status: string; conclusion: string | null }
> = {
  pending: { status: "queued", conclusion: null },
  starting: { status: "in_progress", conclusion: null },
  running: { status: "in_progress", conclusion: null },
  success: { status: "completed", conclusion: "success" },
  failure: { status: "completed", conclusion: "failure" },
  skipped: { status: "completed", conclusion: "skipped" },
  cancelled: { status: "completed", conclusion: "skipped" },
  simulated: { status: "completed", conclusion: "simulated" },
  no_credentials: { status: "completed", conclusion: "no_credentials" },
};

// the workflows of a batch drawn as one chain, each node a workflow
function BatchGraph({
  batch,
  selected,
  onSelect,
}: {
  batch: Batch;
  selected: string | null;
  onSelect: (file: string) => void;
}) {
  const chain: Workflow = {
    file: batch.repo,
    name: batch.repo,
    events: [],
    dispatchable: false,
    lastRun: null,
    inputs: [],
    environments: [],
    jobs: batch.items.map((item, index) => ({
      id: item.file,
      name: item.name,
      environment: null,
      needs: index ? [batch.items[index - 1].file] : [],
      steps: [],
      secrets: [],
    })),
  };
  const runJobs: RunJob[] = batch.items.map((item, index) => ({
    id: index + 1,
    name: item.name,
    htmlUrl: "",
    steps: [],
    ...ITEM_RUN[item.state],
  }));
  return (
    <WorkflowGraph
      workflow={chain}
      runJobs={runJobs}
      selectedJob={selected}
      onSelectJob={onSelect}
      focusJob={
        batch.items.find((i) => i.state === "starting" || i.state === "running")
          ?.file ?? selected
      }
    />
  );
}

// the jobs of a batch item's run: the live run, or GitHub's latest real run in free mode
function useItemJobs(batch: Batch, item: BatchItem) {
  const run = useRunnerStore(
    (s) => s.runs.find((r) => r.key === item.runKey) ?? null,
  );
  const live = useLiveRun(run);
  const free = run?.started.mode === "simulate";
  const last = useLastRealRun(batch.repo, batch.ref, item.file, free);
  const real = useRealRun(
    batch.repo,
    free ? (last.data?.id ?? undefined) : undefined,
  );
  return (free ? real.data : live.data)?.jobs ?? null;
}

function ItemPanel({ batch, item }: { batch: Batch; item: BatchItem }) {
  const openRun = useRunnerStore((s) => s.openRun);
  const jobs = useItemJobs(batch, item);
  const state = STATE[item.state];
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusIcon state={state.icon} size={16} />
        <h3 className="text-sm font-semibold">{item.name}</h3>
        <span className={cn("text-[11px] font-medium", state.tone)}>
          {state.label}
        </span>
        <span className="font-mono text-[11px] text-muted-foreground">
          {item.file}
        </span>
        {item.runKey && (
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={() => item.runKey && openRun(item.runKey)}
          >
            Open run
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              size={14}
              data-icon="inline-end"
            />
          </Button>
        )}
      </div>
      {item.message && (
        <p
          className={cn(
            "text-xs",
            item.state === "failure"
              ? "text-red-600 dark:text-red-400"
              : item.state === "no_credentials"
                ? "text-amber-600 dark:text-amber-400"
                : "text-muted-foreground",
          )}
        >
          {item.message}
        </p>
      )}
      {jobs && jobs.length > 0 ? (
        <StepsList
          steps={jobs.map((job) => ({
            text: job.name,
            state: stepStateOf(job.status, job.conclusion),
          }))}
          onSelect={() => item.runKey && openRun(item.runKey)}
        />
      ) : item.state === "pending" ? (
        <p className="text-xs text-muted-foreground">Waiting for its turn…</p>
      ) : item.runKey ? (
        <StepsSkeleton rows={3} />
      ) : (
        <p className="text-xs text-muted-foreground">No jobs to show.</p>
      )}
    </section>
  );
}

export function BatchView({ batch }: { batch: Batch }) {
  const openBatch = useRunnerStore((s) => s.openBatch);
  const running = batch.status === "running";
  const [selected, setSelected] = useState<string | null>(null);
  // follows the workflow in progress until one is picked
  const selectedItem =
    batch.items.find((i) => i.file === selected) ??
    batch.items.find((i) => i.state === "starting" || i.state === "running") ??
    batch.items.find((i) => i.state === "failure") ??
    batch.items[0];
  useTicker(running);
  const failed = batch.items.filter((i) => i.state === "failure").length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => openBatch(false)}
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={14} /> Workflows
          </button>
          <div className="flex items-center gap-2">
            <StatusIcon
              state={
                running
                  ? "running"
                  : failed
                    ? "failure"
                    : batch.mode === "simulate"
                      ? "simulated"
                      : "success"
              }
              size={22}
            />
            <h2 className="text-lg font-semibold">Run all workflows</h2>
            <Badge
              variant={batch.mode === "simulate" ? "secondary" : "outline"}
            >
              {batch.mode === "simulate" ? "Simulated" : "Live"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {running
              ? "Running one by one. Click any started workflow for its jobs, steps and logs."
              : batch.status === "cancelled"
                ? "Stopped. Workflows already started keep running on GitHub."
                : failed
                  ? `Finished with ${failed} failed workflow(s). Click a card for details.`
                  : batch.mode === "simulate"
                    ? "Playback finished. Nothing was executed, so check each card's real GitHub result."
                    : "All workflows finished."}{" "}
            Took {duration(batch.startedAt, batch.finishedAt)}.
          </p>
        </div>
        {running && (
          <div className="flex gap-2">
            <Button variant="destructive" onClick={cancelRunAll}>
              <HugeiconsIcon
                icon={CancelCircleIcon}
                size={14}
                data-icon="inline-start"
              />
              Stop
            </Button>
          </div>
        )}
      </div>

      <SummaryCards batch={batch} />

      {batch.mode === "live" && (
        <p className="text-xs text-muted-foreground">
          Runs started from here use the secrets and variables already saved in
          GitHub, and each input&apos;s default. To type in values, run a
          workflow on its own.
        </p>
      )}

      <BatchGraph
        batch={batch}
        selected={selectedItem?.file ?? null}
        onSelect={setSelected}
      />

      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <aside className="flex flex-col gap-1">
          <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
            Workflows
          </p>
          <ScrollList
            active={Math.max(
              0,
              batch.items.findIndex((i) => i.file === selectedItem?.file),
            )}
          >
            {batch.items.map((item) => (
              <button
                key={item.file}
                type="button"
                onClick={() => setSelected(item.file)}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted",
                  selectedItem?.file === item.file && "bg-muted font-medium",
                )}
              >
                <StatusIcon state={STATE[item.state].icon} size={14} />
                <span className="truncate">{item.name}</span>
                <span className="ml-auto shrink-0 text-[11px] text-muted-foreground tabular-nums">
                  {duration(item.startedAt, item.finishedAt)}
                </span>
              </button>
            ))}
          </ScrollList>
        </aside>
        {selectedItem && <ItemPanel batch={batch} item={selectedItem} />}
      </div>
    </div>
  );
}
