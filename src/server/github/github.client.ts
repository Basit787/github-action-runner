import axios, {
  type AxiosInstance,
  type AxiosResponse,
  isAxiosError,
} from "axios";
import { AppError, Errors } from "@/server/core/errors";

type RequestInit = { method?: string; body?: unknown };

// thin REST wrapper; one instance per request, holding that request's token
export class GitHubClient {
  private readonly http: AxiosInstance;

  constructor(private readonly token?: string) {
    this.http = axios.create({
      baseURL: "https://api.github.com",
      timeout: 20_000,
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      // statuses are mapped to AppError below instead of axios throwing
      validateStatus: () => true,
    });
  }

  get authenticated(): boolean {
    return Boolean(this.token);
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.send<T>(() =>
      this.http.request<T>({
        url: path,
        method: init.method ?? "GET",
        data: init.body,
      }),
    );
    if (res.status >= 400) throw this.toError(res);
    return (res.status === 204 || res.data === "" ? undefined : res.data) as T;
  }

  // GitHub answers with a redirect to a signed URL; axios (follow-redirects) drops the auth header on that hop
  async text(path: string): Promise<string> {
    const res = await this.send<string>(() =>
      this.http.get<string>(path, { responseType: "text" }),
    );
    if (res.status >= 400) throw this.toError(res);
    return res.data;
  }

  // raw.githubusercontent.com does not count against the REST API rate limit
  async raw(repo: string, sha: string, path: string): Promise<string> {
    const res = await this.send<string>(() =>
      axios.get<string>(
        `https://raw.githubusercontent.com/${repo}/${sha}/${path}`,
        {
          headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
          responseType: "text",
          timeout: 20_000,
          validateStatus: () => true,
        },
      ),
    );
    if (res.status === 404) throw Errors.notFound(`GitHub: ${path} not found`);
    if (res.status >= 400) {
      throw Errors.upstream(`GitHub: could not download ${path}`);
    }
    return res.data;
  }

  // for lookups where "not there" or "not allowed" just means "none"
  async optional<T>(promise: Promise<T>, fallback: T): Promise<T> {
    try {
      return await promise;
    } catch (error) {
      if (
        error instanceof AppError &&
        ["UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND"].includes(error.code)
      ) {
        return fallback;
      }
      throw error;
    }
  }

  // network failures (DNS, timeout) have no response; report them as an upstream error
  private async send<T>(
    call: () => Promise<AxiosResponse<T>>,
  ): Promise<AxiosResponse<T>> {
    try {
      return await call();
    } catch (error) {
      if (isAxiosError(error)) {
        throw Errors.upstream(`Could not reach GitHub: ${error.message}`);
      }
      throw error;
    }
  }

  private toError(res: AxiosResponse): AppError {
    const data = (typeof res.data === "object" ? res.data : {}) as {
      message?: string;
    };
    const message = `GitHub: ${data?.message ?? res.statusText}`;
    if (res.status === 401) {
      return Errors.unauthorized(`${message}. Check your GitHub token.`);
    }
    if (
      (res.status === 403 || res.status === 429) &&
      res.headers["x-ratelimit-remaining"] === "0"
    ) {
      const resetAt = Number(res.headers["x-ratelimit-reset"]) * 1000;
      const minutes = Math.max(1, Math.ceil((resetAt - Date.now()) / 60_000));
      return Errors.rateLimited(
        this.token
          ? `GitHub rate limit for this token reached. It resets in about ${minutes} min.`
          : `GitHub allows 60 requests an hour without a token, and this network has used them. It resets in about ${minutes} min, or add a token to get 5,000 an hour.`,
        Number.isFinite(resetAt) ? resetAt : undefined,
      );
    }
    if (res.status === 403) {
      return Errors.forbidden(`${message}. The token lacks a permission.`);
    }
    if (res.status === 404) return Errors.notFound(message);
    if (res.status === 409) return Errors.conflict(message);
    if (res.status === 422) {
      return new AppError("VALIDATION_ERROR", message, 422);
    }
    return Errors.upstream(message);
  }
}
