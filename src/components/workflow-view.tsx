"use client";

import { PlayIcon, Rocket01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { LastRealRun } from "@/components/last-real-run";
import { RunDialog } from "@/components/run-dialog";
import { StatusIcon, toRunState } from "@/components/status-icon";
import { Badge } from "@/components/ui/badge";
import { GlowingEffect } from "@/components/ui/glowing-effect";
import { Button as MovingBorderButton } from "@/components/ui/moving-border";
import { envTone, WorkflowGraph } from "@/components/workflow-graph";
import type { Repo, Workflow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useLiveRun } from "@/queries/runs";
import { type SessionRun, useRunnerStore } from "@/stores/runner-store";

function RunRow({ run }: { run: SessionRun }) {
  const openRun = useRunnerStore((s) => s.openRun);
  const live = useLiveRun(run);
  const state =
    run.started.mode === "simulate"
      ? "simulated"
      : live.data
        ? toRunState(live.data.status, live.data.conclusion)
        : "queued";
  return (
    <button
      type="button"
      onClick={() => openRun(run.key)}
      className="flex w-full items-center gap-3 px-4 py-3 text-left text-xs hover:bg-muted/60"
    >
      <StatusIcon state={state} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {run.workflowName}
          {run.started.runId ? (
            <span className="text-muted-foreground"> #{run.started.runId}</span>
          ) : null}
        </p>
        <p className="text-muted-foreground">
          {run.started.mode === "simulate"
            ? "Simulated"
            : run.started.mode === "rerun"
              ? "Re-run"
              : "Manual run"}{" "}
          · {run.ref} · {new Date(run.startedAt).toLocaleTimeString()}
        </p>
      </div>
    </button>
  );
}

export function WorkflowView({
  repo,
  workflow,
}: {
  repo: Repo;
  workflow: Workflow;
}) {
  const authed = useRunnerStore((s) => Boolean(s.token));
  const runs = useRunnerStore((s) => s.runs).filter(
    (r) => r.repo === repo.fullName && r.file === workflow.file,
  );
  const [open, setOpen] = useState(false);
  const [selectedJob, setSelectedJob] = useState<string | null>(
    workflow.jobs[0]?.id ?? null,
  );
  const job = workflow.jobs.find((j) => j.id === selectedJob);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold">{workflow.name}</h2>
          <LastRealRun
            repo={repo.fullName}
            ref={repo.ref}
            file={workflow.file}
            className="my-1"
          />
          <p className="font-mono text-xs text-muted-foreground">
            .github/workflows/{workflow.file}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {workflow.events.map((e) => (
              <Badge key={e} variant="outline" className="gap-1">
                <HugeiconsIcon icon={Rocket01Icon} size={11} />
                {e}
              </Badge>
            ))}
            {workflow.environments
              .filter((g) => g.name)
              .map((g) => (
                <span
                  key={g.name}
                  className={cn(
                    "rounded px-1.5 py-0.5 text-[10px] font-medium",
                    envTone(workflow, g.name),
                  )}
                >
                  {g.name}
                </span>
              ))}
          </div>
        </div>
        <MovingBorderButton
          type="button"
          onClick={() => setOpen(true)}
          disabled={workflow.jobs.length === 0}
          borderRadius="0.6rem"
          duration={3500}
          containerClassName="h-9 w-auto disabled:opacity-50"
          borderClassName={
            authed
              ? "bg-[radial-gradient(#10b981_40%,transparent_60%)]"
              : "bg-[radial-gradient(#f59e0b_40%,transparent_60%)]"
          }
          className="gap-1.5 border-border bg-primary px-4 text-xs font-medium text-primary-foreground"
        >
          <HugeiconsIcon icon={PlayIcon} size={14} />
          {!authed
            ? "Run workflow"
            : workflow.dispatchable
              ? "Run workflow"
              : "Re-run workflow"}
        </MovingBorderButton>
      </div>

      <div className="relative rounded-xl">
        <GlowingEffect
          spread={60}
          glow
          proximity={80}
          inactiveZone={0.01}
          borderWidth={2}
          disabled={false}
        />
        <WorkflowGraph
          workflow={workflow}
          selectedJob={selectedJob}
          onSelectJob={setSelectedJob}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="relative rounded-xl border bg-card">
          <GlowingEffect
            spread={40}
            glow
            proximity={64}
            inactiveZone={0.01}
            borderWidth={2}
            disabled={false}
          />
          <div className="border-b px-4 py-3">
            <p className="text-sm font-medium">
              {job ? job.name : "Select a job"}
            </p>
            <p className="text-xs text-muted-foreground">
              {job
                ? `${job.environment ? `environment ${job.environment} · ` : ""}${job.needs.length ? `needs ${job.needs.join(", ")}` : "starts first"}`
                : "Click a job in the graph"}
            </p>
          </div>
          <ol className="divide-y">
            {job?.steps.map((step, index) => (
              <li
                key={`${index}-${step.name}`}
                className="flex items-start gap-3 px-4 py-2 text-xs"
              >
                <span className="mt-0.5 w-4 shrink-0 text-right text-muted-foreground">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <p className="truncate">{step.name}</p>
                  {(step.uses || step.run) && (
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {step.uses ?? step.run?.split("\n")[0]}
                    </p>
                  )}
                </div>
              </li>
            ))}
            {job && job.steps.length === 0 && (
              <li className="px-4 py-3 text-xs text-muted-foreground">
                This job has no steps (reusable workflow).
              </li>
            )}
          </ol>
        </section>

        <section className="relative rounded-xl border bg-card">
          <GlowingEffect
            spread={40}
            glow
            proximity={64}
            inactiveZone={0.01}
            borderWidth={2}
            disabled={false}
          />
          <div className="border-b px-4 py-3">
            <p className="text-sm font-medium">Environments</p>
            <p className="text-xs text-muted-foreground">
              Secrets and variables each environment&apos;s jobs read
            </p>
          </div>
          <ul className="divide-y">
            {workflow.environments.map((group) => (
              <li
                key={group.name ?? ""}
                className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium">
                    {group.name ? (
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5",
                          envTone(workflow, group.name),
                        )}
                      >
                        {group.name}
                      </span>
                    ) : (
                      "Repository"
                    )}
                  </p>
                  <p className="mt-1 truncate text-muted-foreground">
                    {group.jobs.join(", ")}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Badge variant="secondary">
                    {group.secrets.length} secrets
                  </Badge>
                  <Badge variant="outline">{group.vars.length} vars</Badge>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="relative rounded-xl border bg-card">
        <GlowingEffect
          spread={40}
          glow
          proximity={64}
          inactiveZone={0.01}
          borderWidth={2}
          disabled={false}
        />
        <div className="border-b px-4 py-3">
          <p className="text-sm font-medium">Runs in this session</p>
        </div>
        {runs.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">
            No runs yet. Start one with the button above.
          </p>
        ) : (
          <div className="divide-y">
            {runs.map((run) => (
              <RunRow key={run.key} run={run} />
            ))}
          </div>
        )}
      </section>

      <RunDialog
        repo={repo}
        workflow={workflow}
        open={open}
        onOpenChange={setOpen}
      />
    </div>
  );
}
