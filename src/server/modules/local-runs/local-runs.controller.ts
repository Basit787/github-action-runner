import { ok, parseBody, validate } from "@/server/core/http";
import { localRunParamsSchema, startLocalRunSchema } from "./local-runs.schema";
import { getLocalRun, startLocalRun } from "./local-runs.service";

type Params<T> = { params: Promise<T> };

// no GitHub token: the workflow runs in a Vercel Sandbox instead of on GitHub Actions
export const localRunsController = {
  async start(request: Request) {
    const input = await parseBody(request, startLocalRunSchema);
    return ok({ run: await startLocalRun(input) }, 201);
  },

  async get(_request: Request, { params }: Params<{ name: string }>) {
    const { name } = validate(localRunParamsSchema, await params);
    return ok({ run: await getLocalRun(name) });
  },
};
