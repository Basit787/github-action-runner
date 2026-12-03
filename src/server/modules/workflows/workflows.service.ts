import { isMap, isScalar, isSeq, parseDocument } from "yaml";
import type { LastRun, Workflow } from "@/lib/types";
import { Errors } from "@/server/core/errors";
import { workflowFile } from "@/server/core/schemas";
import type { GitHubClient } from "@/server/github/github.client";
import { invalidWorkflow, parseWorkflow } from "./workflows.parser";

const workflowPath = (repo: string, file: string, ref: string) =>
  `/repos/${repo}/contents/.github/workflows/${encodeURIComponent(file)}?ref=${encodeURIComponent(ref)}`;

async function readSource(
  gh: GitHubClient,
  repo: string,
  ref: string,
  file: string,
): Promise<{ source: string; sha: string }> {
  const data = await gh.request<{ content: string; sha: string }>(
    workflowPath(repo, file, ref),
  );
  return {
    source: Buffer.from(data.content, "base64").toString("utf8"),
    sha: data.sha,
  };
}

export async function readWorkflow(
  gh: GitHubClient,
  repo: string,
  ref: string,
  file: string,
): Promise<Workflow> {
  const { source } = await readSource(gh, repo, ref, file);
  try {
    return parseWorkflow(file, source);
  } catch {
    return invalidWorkflow(file);
  }
}

// file names come from the caller when known, else one API call lists them;
// contents come from raw.githubusercontent.com at the exact commit
export async function listWorkflows(
  gh: GitHubClient,
  repo: string,
  ref: string,
  sha: string,
  knownFiles?: string[],
): Promise<Workflow[]> {
  const files =
    knownFiles ??
    (
      await gh.optional(
        gh.request<{ name: string; type: string }[]>(
          `/repos/${repo}/contents/.github/workflows?ref=${encodeURIComponent(ref)}`,
        ),
        [],
      )
    )
      .filter((f) => f.type === "file")
      .map((f) => f.name);
  return Promise.all(
    files
      .filter((name) => workflowFile.safeParse(name).success)
      .sort((a, b) => a.localeCompare(b))
      .map(async (name) => {
        const source = await gh.raw(repo, sha, `.github/workflows/${name}`);
        try {
          return parseWorkflow(name, source);
        } catch {
          return invalidWorkflow(name);
        }
      }),
  );
}

export async function latestRun(
  gh: GitHubClient,
  repo: string,
  ref: string,
  file: string,
): Promise<LastRun | null> {
  const data = await gh.optional(
    gh.request<{
      workflow_runs: {
        id: number;
        event: string;
        head_sha: string;
        run_attempt?: number;
        status: string;
        conclusion: string | null;
        created_at: string;
        html_url: string;
      }[];
    }>(
      `/repos/${repo}/actions/workflows/${encodeURIComponent(file)}/runs?branch=${encodeURIComponent(ref)}&per_page=1`,
    ),
    { workflow_runs: [] },
  );
  const run = data.workflow_runs[0];
  return run
    ? {
        id: run.id,
        event: run.event,
        commit: run.head_sha.slice(0, 7),
        attempt: run.run_attempt ?? 1,
        status: run.status,
        conclusion: run.conclusion,
        createdAt: run.created_at,
        htmlUrl: run.html_url,
      }
    : null;
}

// adds `workflow_dispatch:` to the file's `on:` with a commit, keeping its comments and layout
export async function enableManualRuns(
  gh: GitHubClient,
  repo: string,
  ref: string,
  file: string,
): Promise<Workflow> {
  const { source, sha } = await readSource(gh, repo, ref, file);
  const doc = parseDocument(source);
  const on = doc.get("on", true);
  if (isMap(on)) {
    if (!on.has("workflow_dispatch")) on.set("workflow_dispatch", null);
  } else if (isSeq(on)) {
    on.add("workflow_dispatch");
  } else if (isScalar(on) && typeof on.value === "string") {
    doc.set(
      "on",
      doc.createNode({ [on.value]: null, workflow_dispatch: null }),
    );
  } else {
    throw Errors.validation("Could not find the workflow's `on:` triggers");
  }
  const updated = doc.toString({ nullStr: "", flowCollectionPadding: false });
  await gh.request(`/repos/${repo}/contents/.github/workflows/${file}`, {
    method: "PUT",
    body: {
      message: `ci: allow manual runs of ${file} (workflow_dispatch)`,
      content: Buffer.from(updated).toString("base64"),
      sha,
      branch: ref,
    },
  });
  return parseWorkflow(file, updated);
}
