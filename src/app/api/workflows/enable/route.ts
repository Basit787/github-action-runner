import { route } from "@/server/core/http";
import { workflowsController } from "@/server/modules/workflows/workflows.controller";

export const POST = route(workflowsController.enable);
