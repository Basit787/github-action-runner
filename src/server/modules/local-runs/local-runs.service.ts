import { randomBytes } from "node:crypto";
import { Sandbox } from "@vercel/sandbox";
import type { RunJob, RunStatus, StartedRun } from "@/lib/types";
import { AppError, Errors } from "@/server/core/errors";
import { GitHubClient } from "@/server/github/github.client";
import { resolveRef } from "@/server/github/public-source";
import type { StartLocalRunInput } from "./local-runs.schema";
import { type PlanMeta, planRun, WR } from "./planner";
import { ENV_JS, FILL_JS, MASK_JS } from "./sandbox-scripts";

// Hobby allows 45 minutes per sandbox; a run that outlives it is reported as timed out
const TIMEOUT_MS = 45 * 60 * 1000;
const LOG_LINES = 3_000;

function notConfigured(error: unknown): AppError {
  const message = error instanceof Error ? error.message : String(error);
  return new AppError(
    "INTERNAL_ERROR",
    `Local runs use Vercel Sandbox, which is not set up for this app: ${message}. On Vercel it works automatically; locally run \`vercel link\` and \`vercel env pull\`.`,
    503,
  );
}

export async function startLocalRun(
  input: StartLocalRunInput,
): Promise<StartedRun> {
  const { sha } = await resolveRef(input.repo, input.ref);
  const source = await new GitHubClient().raw(
    input.repo,
    sha,
    `.github/workflows/${input.file}`,
  );
  const nonce = randomBytes(6).toString("hex");
  const plan = planRun(source, { ...input, sha, nonce });

  let sandbox: Sandbox;
  try {
    sandbox = await Sandbox.create({
      source: {
        type: "git",
        url: `https://github.com/${input.repo}.git`,
        revision: sha,
      },
      resources: { vcpus: 2 },
      timeout: TIMEOUT_MS,
    });
  } catch (error) {
    throw notConfigured(error);
  }

  try {
    await sandbox.writeFiles(
      Object.entries({
        ...plan.files,
        [`${WR}/plan.json`]: JSON.stringify(plan.meta),
        [`${WR}/mask.js`]: MASK_JS,
        [`${WR}/fill.js`]: FILL_JS,
        [`${WR}/env.js`]: ENV_JS,
      }).map(([path, content]) => ({ path, content: Buffer.from(content) })),
    );
    // secrets reach the sandbox only as this command's environment
    await sandbox.runCommand({
      cmd: "bash",
      args: [
        "-c",
        `WR_NODE=$(command -v node); bash ${WR}/main.sh 2>&1 | "$WR_NODE" ${WR}/mask.js ${WR}/run.log`,
      ],
      env: plan.env,
      detached: true,
    });
  } catch (error) {
    await sandbox.stop().catch(() => undefined);
    throw Errors.upstream(
      `Could not start the sandbox run: ${(error as Error).message}`,
    );
  }

  return {
    runId: 0,
    attempt: 1,
    mode: "local",
    sandbox: sandbox.name,
    htmlUrl: "",
    created: [],
  };
}

async function read(sandbox: Sandbox, path: string): Promise<string | null> {
  const buffer = await sandbox.readFileToBuffer({ path });
  return buffer ? buffer.toString("utf8") : null;
}

const STAMP = /^(\S+Z) (.*)$/;

// rebuilds GitHub's run/job/step shape from the markers the run script prints
export function parseLog(
  meta: PlanMeta,
  log: string,
  ended: boolean,
): RunStatus {
  const prefix = `::wr-${meta.nonce}::`;
  const jobs: RunJob[] = meta.jobs.map((job, j) => ({
    id: j + 1,
    name: job.name,
    status: "queued",
    conclusion: null,
    htmlUrl: "",
    steps: job.steps.map((name, k) => ({
      number: k + 1,
      name,
      status: "queued",
      conclusion: null,
      startedAt: null,
      completedAt: null,
    })),
  }));
  const logs: Record<string, string[]> = {};
  let current: number | null = null;
  let finished = false;

  for (const line of log.split("\n")) {
    const match = STAMP.exec(line);
    if (!match) continue;
    const [, at, text] = match;
    if (!text.startsWith(prefix)) {
      if (current !== null) {
        const key = current + 1;
        if (!logs[key]) logs[key] = [];
        logs[key].push(line);
      }
      continue;
    }
    const parts = text.slice(prefix.length).split("::");
    if (parts[0] === "run") finished = true;
    const job = jobs[Number(parts[1])];
    if (!job) continue;
    if (parts[0] === "job" && parts[2] === "start") {
      job.status = "in_progress";
      current = Number(parts[1]);
    } else if (parts[0] === "job" && parts[2] === "end") {
      job.status = "completed";
      job.conclusion = parts[3] ?? "failure";
      current = null;
    } else if (parts[0] === "step") {
      const step = job.steps[Number(parts[2])];
      if (!step) continue;
      if (parts[3] === "start") {
        step.status = "in_progress";
        step.startedAt = at;
      } else {
        step.status = "completed";
        step.conclusion = parts[4] ?? "failure";
        step.startedAt ??= at;
        step.completedAt = at;
      }
    }
  }

  // the sandbox stopped (time limit) before the script finished: what was still going failed
  if (ended && !finished) {
    for (const job of jobs) {
      if (job.status === "completed") continue;
      job.status = "completed";
      job.conclusion = "failure";
      for (const step of job.steps) {
        if (step.status === "completed") continue;
        step.conclusion =
          step.status === "in_progress" ? "timed_out" : "skipped";
        step.status = "completed";
      }
    }
  }

  const done = finished || ended;
  const conclusions = jobs.map((j) => j.conclusion);
  return {
    id: 0,
    attempt: 1,
    status: done
      ? "completed"
      : jobs.some((j) => j.status !== "queued")
        ? "in_progress"
        : "queued",
    conclusion: !done
      ? null
      : conclusions.includes("failure")
        ? "failure"
        : conclusions.includes("no_credentials")
          ? "no_credentials"
          : conclusions.includes("unsupported")
            ? "unsupported"
            : "success",
    htmlUrl: "",
    jobs,
    logs: Object.fromEntries(
      Object.entries(logs).map(([id, lines]) => [
        id,
        lines.slice(-LOG_LINES).join("\n"),
      ]),
    ),
  };
}

export async function getLocalRun(name: string): Promise<RunStatus> {
  let sandbox: Sandbox;
  try {
    sandbox = await Sandbox.get({ name });
  } catch (error) {
    if (error instanceof Error && /not.?found|404/i.test(error.message)) {
      throw Errors.notFound(
        "This local run has ended and its sandbox is gone.",
      );
    }
    throw notConfigured(error);
  }
  const ended = sandbox.status !== "running" && sandbox.status !== "pending";
  if (ended)
    throw Errors.notFound(
      "This local run's sandbox has stopped; its results are no longer available.",
    );
  const [metaText, log] = await Promise.all([
    read(sandbox, `${WR}/plan.json`),
    read(sandbox, `${WR}/run.log`),
  ]);
  if (!metaText) throw Errors.notFound("This sandbox has no run.");
  const run = parseLog(JSON.parse(metaText) as PlanMeta, log ?? "", false);
  // the result is final and the browser keeps it; the sandbox is no longer needed
  if (run.status === "completed") await sandbox.stop().catch(() => undefined);
  return run;
}
