import { route } from "@/server/core/http";
import { workflowsController } from "@/server/modules/workflows/workflows.controller";

export const GET = route(workflowsController.lastRun);
