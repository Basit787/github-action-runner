import { z } from "zod";
import { branchRef, repoName } from "@/server/core/schemas";

export const loadRepoSchema = z.object({
  repo: repoName,
  ref: z
    .string()
    .optional()
    .transform((value) => value?.trim() || undefined)
    .pipe(branchRef.optional()),
});
