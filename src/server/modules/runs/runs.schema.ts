import { z } from "zod";
import {
  branchRef,
  environmentName,
  NAME_RE,
  positiveId,
  repoName,
  workflowFile,
} from "@/server/core/schemas";

const values = z
  .record(environmentName, z.record(z.string().regex(NAME_RE), z.string()))
  .default({});

export const startRunSchema = z.object({
  repo: repoName,
  ref: branchRef,
  file: workflowFile,
  inputs: z.record(z.string(), z.string()).default({}),
  secrets: values,
  vars: values,
});
export type StartRunInput = z.output<typeof startRunSchema>;

export const runParamsSchema = z.object({ id: positiveId });
export const jobParamsSchema = z.object({ id: positiveId, jobId: positiveId });
export const repoQuerySchema = z.object({ repo: repoName });

export const cleanupSchema = z.object({
  repo: repoName,
  created: z
    .array(
      z.object({
        kind: z.enum(["secret", "variable", "environment"]),
        scope: environmentName,
        name: z.string().min(1).max(255),
      }),
    )
    .max(200),
});
