import { z } from "zod";
import { startRunSchema } from "@/server/modules/runs/runs.schema";

export const startLocalRunSchema = startRunSchema;
export type StartLocalRunInput = z.output<typeof startLocalRunSchema>;

export const localRunParamsSchema = z.object({
  name: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});
