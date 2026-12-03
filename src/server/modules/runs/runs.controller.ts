import {
  githubToken,
  ok,
  parseBody,
  parseQuery,
  requireGithubToken,
  validate,
} from "@/server/core/http";
import { GitHubClient } from "@/server/github/github.client";
import {
  cleanupSchema,
  jobParamsSchema,
  repoQuerySchema,
  runParamsSchema,
  startRunSchema,
} from "./runs.schema";
import {
  cleanupRun,
  getJobAnnotations,
  getJobLog,
  getRun,
  startRun,
} from "./runs.service";

type Params<T> = { params: Promise<T> };

export const runsController = {
  async start(request: Request) {
    const gh = new GitHubClient(requireGithubToken(request));
    const input = await parseBody(request, startRunSchema);
    return ok({ run: await startRun(gh, input) }, 201);
  },

  async get(request: Request, { params }: Params<{ id: string }>) {
    const { id } = validate(runParamsSchema, await params);
    const { repo } = parseQuery(request, repoQuerySchema);
    return ok({
      run: await getRun(new GitHubClient(githubToken(request)), repo, id),
    });
  },

  async jobLog(
    request: Request,
    { params }: Params<{ id: string; jobId: string }>,
  ) {
    const { jobId } = validate(jobParamsSchema, await params);
    const { repo } = parseQuery(request, repoQuerySchema);
    const gh = new GitHubClient(githubToken(request));
    return ok({ log: await getJobLog(gh, repo, jobId) });
  },

  async jobAnnotations(
    request: Request,
    { params }: Params<{ id: string; jobId: string }>,
  ) {
    const { jobId } = validate(jobParamsSchema, await params);
    const { repo } = parseQuery(request, repoQuerySchema);
    const gh = new GitHubClient(githubToken(request));
    return ok({ annotations: await getJobAnnotations(gh, repo, jobId) });
  },

  async cleanup(request: Request) {
    const gh = new GitHubClient(requireGithubToken(request));
    const { repo, created } = await parseBody(request, cleanupSchema);
    return ok(await cleanupRun(gh, repo, created));
  },
};
