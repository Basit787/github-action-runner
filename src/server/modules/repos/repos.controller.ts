import { githubToken, ok, parseBody } from "@/server/core/http";
import { GitHubClient } from "@/server/github/github.client";
import { loadRepoSchema } from "./repos.schema";
import { loadRepo } from "./repos.service";

export const reposController = {
  // works without a token for public repositories
  async load(request: Request) {
    const input = await parseBody(request, loadRepoSchema);
    const gh = new GitHubClient(githubToken(request));
    return ok({ repo: await loadRepo(gh, input) });
  },
};
