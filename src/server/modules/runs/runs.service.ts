import type {
  JobAnnotation,
  RunStatus,
  StartedRun,
  TempItem,
} from "@/lib/types";
import { AppError, Errors } from "@/server/core/errors";
import type { GitHubClient } from "@/server/github/github.client";
import {
  removeTemporary,
  writeTemporary,
} from "@/server/modules/secrets/secrets.service";
import {
  latestRun,
  readWorkflow,
} from "@/server/modules/workflows/workflows.service";
import type { StartRunInput } from "./runs.schema";

async function findDispatchedRun(
  gh: GitHubClient,
  repo: string,
  file: string,
  ref: string,
  since: number,
): Promise<{ id: number; html_url: string } | undefined> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const data = await gh.request<{
      workflow_runs: { id: number; html_url: string; created_at: string }[];
    }>(
      `/repos/${repo}/actions/workflows/${encodeURIComponent(file)}/runs?event=workflow_dispatch&branch=${encodeURIComponent(ref)}&per_page=5`,
    );
    const run = data.workflow_runs.find(
      (r) => Date.parse(r.created_at) >= since - 5_000,
    );
    if (run) return run;
    await new Promise((resolve) => setTimeout(resolve, 1_500));
  }
  return undefined;
}

export async function startRun(
  gh: GitHubClient,
  input: StartRunInput,
): Promise<StartedRun> {
  const { repo, ref, file } = input;
  const workflow = await readWorkflow(gh, repo, ref, file);
  // push/pull_request workflows cannot be started fresh; re-running the latest run is the API's only way
  const previous = workflow.dispatchable
    ? null
    : await latestRun(gh, repo, ref, file);
  if (!workflow.dispatchable && !previous) {
    throw Errors.validation(
      "This workflow has no workflow_dispatch trigger and no earlier run to re-run. Enable manual runs first.",
    );
  }

  const created = await writeTemporary(
    gh,
    repo,
    workflow,
    input.secrets,
    input.vars,
  );
  try {
    if (previous) {
      await gh.request(`/repos/${repo}/actions/runs/${previous.id}/rerun`, {
        method: "POST",
      });
      return {
        runId: previous.id,
        attempt: previous.attempt + 1,
        mode: "rerun",
        htmlUrl: previous.htmlUrl,
        created,
      };
    }

    const since = Date.now();
    const dispatched = await gh.request<
      { workflow_run_id?: number; html_url?: string } | undefined
    >(
      `/repos/${repo}/actions/workflows/${encodeURIComponent(file)}/dispatches`,
      {
        method: "POST",
        body: { ref, inputs: input.inputs, return_run_details: true },
      },
    );
    const run = dispatched?.workflow_run_id
      ? {
          id: dispatched.workflow_run_id,
          html_url:
            dispatched.html_url ??
            `https://github.com/${repo}/actions/runs/${dispatched.workflow_run_id}`,
        }
      : await findDispatchedRun(gh, repo, file, ref, since);
    if (!run) {
      throw Errors.upstream(
        "The workflow was dispatched but its run did not appear yet. Check the Actions tab on GitHub.",
      );
    }
    return {
      runId: run.id,
      attempt: 1,
      mode: "dispatch",
      htmlUrl: run.html_url,
      created,
    };
  } catch (error) {
    await removeTemporary(gh, repo, created);
    throw error;
  }
}

export async function getRun(
  gh: GitHubClient,
  repo: string,
  runId: number,
): Promise<RunStatus> {
  const [run, jobs] = await Promise.all([
    gh.request<{
      id: number;
      status: string;
      conclusion: string | null;
      html_url: string;
      run_attempt?: number;
    }>(`/repos/${repo}/actions/runs/${runId}`),
    gh.request<{
      jobs: {
        id: number;
        name: string;
        status: string;
        conclusion: string | null;
        html_url: string;
        steps?: {
          number: number;
          name: string;
          status: string;
          conclusion: string | null;
          started_at?: string | null;
          completed_at?: string | null;
        }[];
      }[];
    }>(`/repos/${repo}/actions/runs/${runId}/jobs?per_page=100`),
  ]);
  return {
    id: run.id,
    attempt: run.run_attempt ?? 1,
    status: run.status,
    conclusion: run.conclusion,
    htmlUrl: run.html_url,
    jobs: jobs.jobs.map((job) => ({
      id: job.id,
      name: job.name,
      status: job.status,
      conclusion: job.conclusion,
      htmlUrl: job.html_url,
      steps: (job.steps ?? []).map((s) => ({
        number: s.number,
        name: s.name,
        status: s.status,
        conclusion: s.conclusion,
        startedAt: s.started_at ?? null,
        completedAt: s.completed_at ?? null,
      })),
    })),
  };
}

export async function getJobLog(
  gh: GitHubClient,
  repo: string,
  jobId: number,
): Promise<string> {
  try {
    return await gh.text(`/repos/${repo}/actions/jobs/${jobId}/logs`);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      throw Errors.notFound(
        "The log is not available yet. GitHub publishes it when the job finishes.",
      );
    }
    throw error;
  }
}

// a job is a check run: its annotations carry the failure reasons, and GitHub serves them without a token
export async function getJobAnnotations(
  gh: GitHubClient,
  repo: string,
  jobId: number,
): Promise<JobAnnotation[]> {
  const list = await gh.optional(
    gh.request<
      {
        path: string;
        blob_href: string;
        start_line: number;
        annotation_level: string;
        title: string | null;
        message: string;
      }[]
    >(`/repos/${repo}/check-runs/${jobId}/annotations?per_page=50`),
    [],
  );
  return list.map((a) => ({
    // ".github" marks messages from the runner itself, not from a file
    path: a.path === ".github" ? null : a.path,
    line: a.path === ".github" ? null : a.start_line,
    url: a.path === ".github" ? null : `${a.blob_href}#L${a.start_line}`,
    level: a.annotation_level,
    title: a.title || null,
    message: a.message.trim(),
  }));
}

export async function cleanupRun(
  gh: GitHubClient,
  repo: string,
  created: TempItem[],
): Promise<{ failed: TempItem[] }> {
  return { failed: await removeTemporary(gh, repo, created) };
}
