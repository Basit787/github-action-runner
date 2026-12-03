import {
  githubToken,
  ok,
  parseBody,
  parseQuery,
  requireGithubToken,
} from "@/server/core/http";
import { GitHubClient } from "@/server/github/github.client";
import {
  environmentsOf,
  existingValues,
  markExisting,
} from "@/server/modules/secrets/secrets.service";
import { enableManualRunsSchema, lastRunQuerySchema } from "./workflows.schema";
import { enableManualRuns, latestRun } from "./workflows.service";

export const workflowsController = {
  // the real result on GitHub; public repos work without a token (1 API request)
  async lastRun(request: Request) {
    const { repo, ref, file } = parseQuery(request, lastRunQuerySchema);
    const gh = new GitHubClient(githubToken(request));
    return ok({ lastRun: await latestRun(gh, repo, ref, file) });
  },

  async enable(request: Request) {
    const gh = new GitHubClient(requireGithubToken(request));
    const { repo, ref, file } = await parseBody(
      request,
      enableManualRunsSchema,
    );
    const workflow = await enableManualRuns(gh, repo, ref, file);
    const found = await existingValues(gh, repo, environmentsOf([workflow]));
    return ok({ workflow: markExisting(workflow, found) });
  },
};
