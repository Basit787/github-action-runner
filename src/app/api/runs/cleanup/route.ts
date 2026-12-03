import { route } from "@/server/core/http";
import { runsController } from "@/server/modules/runs/runs.controller";

export const POST = route(runsController.cleanup);
