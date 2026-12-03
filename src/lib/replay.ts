import type { RunStatus } from "./types";

const STEP_MS = 700;

// replays a finished GitHub run step by step, ending in its real conclusions (failures included)
export function createReplay(real: RunStatus) {
  const plan = real.jobs.map((job) => {
    const failed = job.steps.findIndex(
      (s) => s.conclusion === "failure" || s.conclusion === "timed_out",
    );
    // like GitHub, a job stops at its failed step; its cleanup steps then show their real results at once
    const played = failed >= 0 ? failed + 1 : job.steps.length;
    return { job, total: Math.max(1, played) * STEP_MS };
  });
  const total = Math.max(STEP_MS, ...plan.map((p) => p.total));

  function at(elapsed: number): RunStatus {
    const done = elapsed >= total;
    return {
      ...real,
      status: done ? real.status : "in_progress",
      conclusion: done ? real.conclusion : null,
      jobs: plan.map(({ job, total: jobTotal }) => {
        if (elapsed >= jobTotal) return job;
        const reached = Math.floor(elapsed / STEP_MS);
        return {
          ...job,
          status: "in_progress",
          conclusion: null,
          steps: job.steps.map((step, index) =>
            index < reached
              ? step
              : {
                  ...step,
                  status: index === reached ? "in_progress" : "queued",
                  conclusion: null,
                },
          ),
        };
      }),
    };
  }

  return { at, total };
}
