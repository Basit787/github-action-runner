import { route } from "@/server/core/http";
import { localRunsController } from "@/server/modules/local-runs/local-runs.controller";

export const GET = route(localRunsController.get);
