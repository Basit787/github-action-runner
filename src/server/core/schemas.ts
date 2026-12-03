import { z } from "zod";

export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const repoName = z
  .string()
  .trim()
  .transform((value) =>
    value
      .replace(/^https:\/\/github\.com\//, "")
      .replace(/\.git$/, "")
      .replace(/\/+$/, ""),
  )
  .pipe(
    z
      .string()
      .regex(
        /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/,
        "Use a GitHub repository like owner/repo or https://github.com/owner/repo",
      ),
  );

export const branchRef = z
  .string()
  .trim()
  .transform((value) => value.replace(/^\/+|\/+$/g, ""))
  .pipe(
    z
      .string()
      .regex(/^[A-Za-z0-9._/-]{1,200}$/, "Invalid branch name")
      .refine((value) => !value.includes(".."), "Invalid branch name"),
  );

export const workflowFile = z
  .string()
  .regex(/^[A-Za-z0-9._-]+\.ya?ml$/, "Invalid workflow file");

export const environmentName = z
  .string()
  .regex(/^[^\\/'"]{0,255}$/, "Invalid environment name");

export const positiveId = z.coerce.number().int().positive();
