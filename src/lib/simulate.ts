import type { RunJob, RunStatus, Workflow } from "./types";

const STEP_MS = 1_200;

type Planned = {
  id: number;
  key: string;
  name: string;
  start: number;
  steps: { name: string; run?: string; uses?: string; start: number }[];
  end: number;
  // simulated: played through; no_credentials: stops at set-up; skipped: a job it needs could not run
  outcome: "simulated" | "no_credentials" | "skipped";
  played: number;
  missing: string[];
};

// GitHub provides GITHUB_TOKEN to every run; any other secret lives only in the repo's settings
export function missingCredentials(secrets: string[]): string[] {
  return secrets.filter((name) => name !== "GITHUB_TOKEN");
}

// plays a workflow back in the browser: jobs start when their `needs` finish, each step takes STEP_MS
export function createSimulation(workflow: Workflow, _provided: string[] = []) {
  const byId = new Map(workflow.jobs.map((j) => [j.id, j]));
  const planned = new Map<string, Planned>();

  const plan = (key: string, seen = new Set<string>()): Planned => {
    const existing = planned.get(key);
    if (existing) return existing;
    const job = byId.get(key);
    if (!job) throw new Error(`Unknown job ${key}`);
    seen.add(key);
    const upstream = job.needs
      .filter((n) => byId.has(n) && !seen.has(n))
      .map((n) => plan(n, seen));
    const start = Math.max(0, ...upstream.map((u) => u.end));
    const missing = missingCredentials(job.secrets);
    const outcome: Planned["outcome"] = upstream.some(
      (u) => u.outcome !== "simulated",
    )
      ? "skipped"
      : missing.length
        ? "no_credentials"
        : "simulated";
    const names = [
      { name: "Set up job" },
      ...job.steps,
      ...(job.steps.length === 0 ? [{ name: "Run job" }] : []),
      { name: "Complete job" },
    ];
    const steps = names.map((step, index) => ({
      ...step,
      start: start + index * STEP_MS,
    }));
    const played =
      outcome === "simulated"
        ? steps.length
        : outcome === "no_credentials"
          ? 1
          : 0;
    const result: Planned = {
      id: workflow.jobs.indexOf(job) + 1,
      key,
      name: job.name,
      start,
      steps,
      end: start + played * STEP_MS,
      outcome,
      played,
      missing,
    };
    planned.set(key, result);
    return result;
  };
  for (const job of workflow.jobs) plan(job.id);
  const jobs = [...planned.values()].sort((a, b) => a.id - b.id);
  const total = Math.max(0, ...jobs.map((j) => j.end));

  function at(elapsed: number): RunStatus {
    const runJobs: RunJob[] = jobs.map((job) => {
      const state =
        elapsed >= job.end
          ? "completed"
          : elapsed >= job.start
            ? "in_progress"
            : "queued";
      return {
        id: job.id,
        name: job.name,
        status: state,
        conclusion: state === "completed" ? job.outcome : null,
        htmlUrl: "",
        steps: job.steps.map((step, index) => {
          if (index >= job.played) {
            const over = elapsed >= job.end;
            return {
              number: index + 1,
              name: step.name,
              status: over ? "completed" : "queued",
              conclusion: over ? "skipped" : null,
            };
          }
          const done = elapsed >= step.start + STEP_MS;
          const running = !done && elapsed >= step.start;
          return {
            number: index + 1,
            name: step.name,
            status: done ? "completed" : running ? "in_progress" : "queued",
            conclusion: done
              ? job.outcome === "no_credentials"
                ? "no_credentials"
                : "simulated"
              : null,
          };
        }),
      };
    });
    const done = elapsed >= total;
    return {
      id: 0,
      attempt: 1,
      status: done ? "completed" : elapsed > 0 ? "in_progress" : "queued",
      conclusion: done
        ? jobs.some((j) => j.outcome === "no_credentials")
          ? "no_credentials"
          : "simulated"
        : null,
      htmlUrl: "",
      jobs: runJobs,
    };
  }

  function log(jobId: number): string {
    const job = jobs.find((j) => j.id === jobId);
    if (!job) return "";
    const source = byId.get(job.key);
    const stamp = (ms: number) =>
      new Date(Date.UTC(2026, 0, 1, 0, 0, 0, ms)).toISOString();
    const lines = [
      `${stamp(job.start)} [simulated] Nothing was executed. This log is generated from the workflow file.`,
    ];
    for (const step of job.steps) {
      lines.push(`${stamp(step.start)} ##[group]${step.name}`);
      if (step.uses)
        lines.push(
          `${stamp(step.start)} Download action repository '${step.uses}'`,
        );
      if (step.run) {
        for (const line of step.run.split("\n"))
          lines.push(`${stamp(step.start)} $ ${line}`);
      }
      if (step.name === "Set up job") {
        for (const name of source?.secrets ?? []) {
          lines.push(
            `${stamp(step.start)} secret ${name}: ${name === "GITHUB_TOKEN" ? "provided by GitHub" : "no credentials found"}`,
          );
        }
        if (job.missing.length) {
          lines.push(
            `${stamp(step.start)} ##[error]No credentials found to run: ${job.missing.join(", ")} can only be read on GitHub. This job did not run.`,
          );
          break;
        }
      }
      if (job.outcome === "skipped") {
        lines.push(
          `${stamp(job.start)} Skipped: a job it needs could not run.`,
        );
        break;
      }
      lines.push(`${stamp(step.start + STEP_MS - 1)} ##[endgroup]`);
    }
    lines.push(
      `${stamp(job.end)} Job finished playback (simulated: nothing ran, so this says nothing about whether it passes)`,
    );
    return lines.join("\n");
  }

  return { at, log, total };
}

export type Simulation = ReturnType<typeof createSimulation>;
