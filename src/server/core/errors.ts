export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  validation: (message: string, details?: unknown) =>
    new AppError("VALIDATION_ERROR", message, 400, details),
  unauthorized: (message: string) => new AppError("UNAUTHORIZED", message, 401),
  forbidden: (message: string) => new AppError("FORBIDDEN", message, 403),
  notFound: (message: string) => new AppError("NOT_FOUND", message, 404),
  conflict: (message: string) => new AppError("CONFLICT", message, 409),
  rateLimited: (message: string, resetAt?: number) =>
    new AppError(
      "RATE_LIMITED",
      message,
      429,
      resetAt ? { resetAt } : undefined,
    ),
  upstream: (message: string) => new AppError("UPSTREAM_ERROR", message, 502),
};
