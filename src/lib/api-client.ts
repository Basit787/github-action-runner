"use client";

import axios, { type InternalAxiosRequestConfig, isAxiosError } from "axios";
import { toast } from "sonner";
import { useRunnerStore } from "@/stores/runner-store";
import type {
  ApiResponse,
  JobAnnotation,
  LastRun,
  Repo,
  RunRequest,
  RunStatus,
  StartedRun,
  TempItem,
  Workflow,
} from "./types";

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const http = axios.create({ baseURL: "/api", timeout: 60_000 });

// the token lives in the zustand store (this tab's sessionStorage) and rides along on every call
http.interceptors.request.use((config) => {
  const token = useRunnerStore.getState().token;
  if (token) config.headers.set("x-github-token", token);
  return config;
});

// unwrap { success, data } and turn { success: false, error } into ApiError
http.interceptors.response.use(
  (response) => {
    const body = response.data as ApiResponse<unknown>;
    if (!body?.success) {
      throw new ApiError(
        body?.error?.code ?? "INTERNAL_ERROR",
        body?.error?.message ?? "Unexpected response",
        response.status,
      );
    }
    return response;
  },
  async (error) => {
    if (isAxiosError<ApiResponse<unknown>>(error)) {
      const body = error.response?.data;
      const config = error.config as
        | (InternalAxiosRequestConfig & { tokenRejected?: boolean })
        | undefined;
      // a bad or expired token must never block the app: drop it and go on without one
      if (
        error.response?.status === 401 &&
        config?.headers.has("x-github-token") &&
        !config.tokenRejected
      ) {
        useRunnerStore.getState().setToken("");
        toast.warning("GitHub rejected your token, so it was removed", {
          description: "Continuing without a token.",
        });
        config.tokenRejected = true;
        config.headers.delete("x-github-token");
        return http.request(config);
      }
      throw new ApiError(
        body && !body.success ? body.error.code : "NETWORK_ERROR",
        body && !body.success ? body.error.message : error.message,
        error.response?.status ?? 0,
      );
    }
    throw error;
  },
);

async function request<T>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  const response = await http.request<ApiResponse<T>>({
    url: path,
    method: init.method ?? "GET",
    data: init.body,
  });
  return (response.data as { data: T }).data;
}

const q = (repo: string) => `repo=${encodeURIComponent(repo)}`;

// one typed function per endpoint; components never call fetch directly
export const apiClient = {
  repos: {
    load: (input: { repo: string; ref?: string }) =>
      request<{ repo: Repo }>("/repos", {
        method: "POST",
        body: input,
      }).then((d) => d.repo),
  },
  workflows: {
    lastRun: (repo: string, ref: string, file: string) =>
      request<{ lastRun: LastRun | null }>(
        `/workflows/last-run?${q(repo)}&ref=${encodeURIComponent(ref)}&file=${encodeURIComponent(file)}`,
      ).then((d) => d.lastRun),
    enable: (input: { repo: string; ref: string; file: string }) =>
      request<{ workflow: Workflow }>("/workflows/enable", {
        method: "POST",
        body: input,
      }).then((d) => d.workflow),
  },
  runs: {
    start: (input: RunRequest) =>
      request<{ run: StartedRun }>("/runs", {
        method: "POST",
        body: input,
      }).then((d) => d.run),
    get: (repo: string, runId: number) =>
      request<{ run: RunStatus }>(`/runs/${runId}?${q(repo)}`).then(
        (d) => d.run,
      ),
    jobLog: (repo: string, runId: number, jobId: number) =>
      request<{ log: string }>(
        `/runs/${runId}/jobs/${jobId}/logs?${q(repo)}`,
      ).then((d) => d.log),
    jobAnnotations: (repo: string, runId: number, jobId: number) =>
      request<{ annotations: JobAnnotation[] }>(
        `/runs/${runId}/jobs/${jobId}/annotations?${q(repo)}`,
      ).then((d) => d.annotations),
    cleanup: (repo: string, created: TempItem[]) =>
      request<{ failed: TempItem[] }>("/runs/cleanup", {
        method: "POST",
        body: { repo, created },
      }).then((d) => d.failed),
  },
};
