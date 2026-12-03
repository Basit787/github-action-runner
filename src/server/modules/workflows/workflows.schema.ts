import { z } from "zod";
import { branchRef, repoName, workflowFile } from "@/server/core/schemas";

export const lastRunQuerySchema = z.object({
  repo: repoName,
  ref: branchRef,
  file: workflowFile,
});

export const enableManualRunsSchema = z.object({
  repo: repoName,
  ref: branchRef,
  file: workflowFile,
});
