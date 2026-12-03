import { route } from "@/server/core/http";
import { reposController } from "@/server/modules/repos/repos.controller";

export const POST = route(reposController.load);
