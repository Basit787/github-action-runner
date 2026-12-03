import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { ApiFailure, ApiSuccess } from "@/lib/types";
import { AppError, Errors } from "./errors";

export function ok<T>(data: T, status = 200): Response {
  return Response.json({ success: true, data } satisfies ApiSuccess<T>, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function fail(error: unknown): Response {
  const appError =
    error instanceof AppError
      ? error
      : new AppError("INTERNAL_ERROR", "Something went wrong", 500);
  if (!(error instanceof AppError)) console.error(error);
  const body: ApiFailure = {
    success: false,
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details ? { details: appError.details } : {}),
    },
  };
  return Response.json(body, { status: appError.status });
}

// every route goes through here, so all responses share one envelope
export function route<C>(
  handler: (request: Request, context: C) => Promise<Response>,
) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      return await handler(request, context);
    } catch (error) {
      // Next.js signals (dynamic bail-out, redirects) must reach the framework untouched
      unstable_rethrow(error);
      return fail(error);
    }
  };
}

export function validate<S extends z.ZodType>(
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
    throw Errors.validation(issues[0]?.message ?? "Invalid request", issues);
  }
  return result.data;
}

export async function parseBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.output<S>> {
  const json = await request.json().catch(() => {
    throw Errors.validation("Request body must be JSON");
  });
  return validate(schema, json);
}

export function parseQuery<S extends z.ZodType>(
  request: Request,
  schema: S,
): z.output<S> {
  return validate(
    schema,
    Object.fromEntries(new URL(request.url).searchParams),
  );
}

// tokens live in the browser tab and arrive per request; nothing is stored server-side
export function githubToken(request: Request): string | undefined {
  return request.headers.get("x-github-token")?.trim() || undefined;
}

export function requireGithubToken(request: Request): string {
  const token = githubToken(request);
  if (!token) {
    throw Errors.unauthorized(
      "This action needs a GitHub token. Add one in Settings.",
    );
  }
  return token;
}
