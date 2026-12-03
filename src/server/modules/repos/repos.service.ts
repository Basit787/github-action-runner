import type { Repo } from "@/lib/types";
import { validate } from "@/server/core/http";
import { branchRef } from "@/server/core/schemas";
import type { GitHubClient } from "@/server/github/github.client";
import { listWorkflowFiles, resolveRef } from "@/server/github/public-source";
import {
  environmentsOf,
  existingValues,
  markExisting,
} from "@/server/modules/secrets/secrets.service";
import {
  latestRun,
  listWorkflows,
} from "@/server/modules/workflows/workflows.service";

type Source = { fullName: string; ref: string; sha: string; files?: string[] };

// with a token: the REST API (5,000 requests/hour, works for private repos)
async function viaApi(
  gh: GitHubClient,
  input: { repo: string; ref?: string },
): Promise<Source> {
  const info = await gh.request<{ full_name: string; default_branch: string }>(
    `/repos/${input.repo}`,
  );
  const ref = input.ref ?? validate(branchRef, info.default_branch);
  const commit = await gh.request<{ sha: string }>(
    `/repos/${info.full_name}/commits/${encodeURIComponent(ref)}`,
  );
  return { fullName: info.full_name, ref, sha: commit.sha };
}

// without a token: git protocol + jsDelivr + raw files, so the 60/hour API limit is not touched;
// only if jsDelivr cannot list the repo does the listing fall back to one API call
async function viaPublicSources(input: {
  repo: string;
  ref?: string;
}): Promise<Source> {
  const { ref, sha } = await resolveRef(input.repo, input.ref);
  const files = await listWorkflowFiles(input.repo, sha);
  return { fullName: input.repo, ref, sha, files: files ?? undefined };
}

export async function loadRepo(
  gh: GitHubClient,
  input: { repo: string; ref?: string },
): Promise<Repo> {
  const { fullName, ref, sha, files } = gh.authenticated
    ? await viaApi(gh, input)
    : await viaPublicSources(input);
  const workflows = await listWorkflows(gh, fullName, ref, sha, files);
  const found = await existingValues(gh, fullName, environmentsOf(workflows));
  return {
    id: `${fullName}@${ref}`,
    fullName,
    ref,
    commit: sha.slice(0, 7),
    workflows: await Promise.all(
      workflows.map(async (w) => ({
        ...markExisting(w, found),
        // without a token runs are only simulated, so skip the lookup and save rate limit
        lastRun:
          w.dispatchable || !gh.authenticated
            ? null
            : await latestRun(gh, fullName, ref, w.file),
      })),
    ),
  };
}
