import { route } from "@/server/core/http";
import { localRunsController } from "@/server/modules/local-runs/local-runs.controller";

// creating the sandbox and cloning the repo can take a while
export const maxDuration = 120;

export const POST = route(localRunsController.start);
