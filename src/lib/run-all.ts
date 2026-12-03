"use client";

import { apiClient } from "@/lib/api-client";
import { createSimulation, missingCredentials } from "@/lib/simulate";
import type { Repo, StartedRun, Workflow } from "@/lib/types";
import { useRunnerStore } from "@/stores/runner-store";

const POLL_MS = 4_000;

const store = () => useRunnerStore.getState();

function isActive(id: string): boolean {
  const batch = store().batch;
  return batch?.id === id && batch.status === "running";
}

// sleeps in short slices so a cancel is noticed quickly
async function wait(ms: number, id: string): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until && isActive(id)) {
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(250, until - Date.now())),
    );
  }
}

// why GitHub can't start this workflow unattended, if it can't
function skipReason(workflow: Workflow): string | null {
  if (workflow.jobs.length === 0) return "No jobs in this workflow";
  if (!workflow.dispatchable && !workflow.lastRun) {
    return "Runs only on push/pull_request and has never run on this branch. Enable manual runs first.";
  }
  const missing = workflow.inputs.find(
    (i) => i.required && !i.default && !i.options?.length,
  );
  return missing
    ? `Needs the input "${missing.name}". Run it on its own to fill it in.`
    : null;
}

async function waitForLiveRun(
  id: string,
  repo: string,
  started: StartedRun,
): Promise<"success" | "failure"> {
  let errors = 0;
  while (isActive(id)) {
    await wait(POLL_MS, id);
    try {
      const run = await apiClient.runs.get(repo, started.runId);
      errors = 0;
      // until GitHub registers a re-run, the API still reports the previous attempt
      if (run.attempt >= started.attempt && run.status === "completed") {
        return run.conclusion === "success" || run.conclusion === "skipped"
          ? "success"
          : "failure";
      }
    } catch (error) {
      if (++errors >= 5) throw error;
    }
  }
  return "failure";
}

export async function runAllWorkflows(repo: Repo): Promise<void> {
  if (store().batch?.status === "running") return;
  const live = Boolean(store().token);
  const id = `batch-${Date.now()}`;
  const workflows = repo.workflows;
  store().startBatch({
    id,
    repo: repo.fullName,
    ref: repo.ref,
    mode: live ? "live" : "simulate",
    status: "running",
    startedAt: Date.now(),
    items: workflows.map((w) => ({
      file: w.file,
      name: w.name,
      state: "pending",
    })),
  });

  for (const [index, workflow] of workflows.entries()) {
    if (!isActive(id)) break;
    const update = (
      patch: Parameters<ReturnType<typeof store>["updateBatchItem"]>[2],
    ) => store().updateBatchItem(id, index, patch);

    const reason = live
      ? skipReason(workflow)
      : workflow.jobs.length
        ? null
        : "No jobs in this workflow";
    if (reason) {
      update({ state: "skipped", message: reason });
      continue;
    }

    update({ state: "starting", startedAt: Date.now() });
    try {
      const started: StartedRun = live
        ? await apiClient.runs.start({
            repo: repo.fullName,
            ref: repo.ref,
            file: workflow.file,
            inputs: Object.fromEntries(
              workflow.inputs.map((i) => [
                i.name,
                i.default ?? i.options?.[0] ?? "",
              ]),
            ),
            // a batch uses the values already saved in GitHub; nothing temporary is written
            secrets: {},
            vars: {},
          })
        : {
            runId: 0,
            attempt: 1,
            mode: "simulate",
            htmlUrl: "",
            created: [],
            provided: [],
          };
      const runKey = `${id}-${index}`;
      store().addRun(
        {
          key: runKey,
          repo: repo.fullName,
          ref: repo.ref,
          file: workflow.file,
          workflowName: workflow.name,
          startedAt: Date.now(),
          started,
        },
        false,
      );
      update({ state: "running", runKey });

      if (live) {
        const result = await waitForLiveRun(id, repo.fullName, started);
        if (!isActive(id)) break;
        update({
          state: result,
          finishedAt: Date.now(),
          message:
            result === "failure"
              ? "The run failed on GitHub. Open it for the failing job and log."
              : undefined,
        });
      } else {
        // the result shown is GitHub's latest real run of this workflow, never an invented pass
        const [last] = await Promise.all([
          apiClient.workflows
            .lastRun(repo.fullName, repo.ref, workflow.file)
            .catch(() => null),
          wait(createSimulation(workflow).total, id),
        ]);
        if (!isActive(id)) break;
        const done = last?.status === "completed";
        const passed =
          last?.conclusion === "success" || last?.conclusion === "skipped";
        const missing = [
          ...new Set(
            workflow.jobs.flatMap((j) => missingCredentials(j.secrets)),
          ),
        ];
        // a pass is shown only when GitHub itself reported one
        update({
          state: done
            ? passed
              ? "success"
              : "failure"
            : !last && missing.length
              ? "no_credentials"
              : "simulated",
          finishedAt: Date.now(),
          message: done
            ? `Real result of GitHub run #${last.id} (${last.commit?.slice(0, 7) ?? ""}).`
            : last
              ? "Its latest run is still going on GitHub, so there is no result yet."
              : missing.length
                ? `No credentials found to run: needs ${missing.join(", ")}.`
                : "Never ran on GitHub for this branch, so there is no real result.",
        });
      }
    } catch (error) {
      update({
        state: "failure",
        finishedAt: Date.now(),
        message: (error as Error).message,
      });
    }
  }

  if (isActive(id)) store().finishBatch(id, "done");
}

export function cancelRunAll(): void {
  const batch = store().batch;
  if (!batch || batch.status !== "running") return;
  const current = batch.items.findIndex(
    (i) => i.state === "starting" || i.state === "running",
  );
  if (current >= 0) {
    store().updateBatchItem(batch.id, current, {
      state: "cancelled",
      finishedAt: Date.now(),
      message: "Stopped here. A run already started keeps going on GitHub.",
    });
  }
  store().finishBatch(batch.id, "cancelled");
}
