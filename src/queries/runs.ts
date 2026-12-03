"use client";

import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import type { RunRequest, RunStatus, Workflow } from "@/lib/types";
import { type SessionRun, useRunnerStore } from "@/stores/runner-store";
import { queryKeys } from "./keys";
import { useSessionQuery } from "./session-cache";

export function useStartRun(workflow: Workflow) {
  const addRun = useRunnerStore((s) => s.addRun);
  return useMutation({
    mutationFn: (input: RunRequest) => apiClient.runs.start(input),
    onSuccess: (started, input) => {
      addRun({
        key: `${started.runId}-${started.attempt}-${Date.now()}`,
        repo: input.repo,
        ref: input.ref,
        file: input.file,
        workflowName: workflow.name,
        startedAt: Date.now(),
        started,
      });
      toast.success(
        started.mode === "rerun"
          ? "Re-run started on GitHub"
          : "Workflow started on GitHub",
        {
          description:
            started.created.length > 0
              ? `${started.created.length} temporary value(s) will be deleted when it finishes.`
              : undefined,
        },
      );
    },
    onError: (error) =>
      toast.error("Could not start the run", { description: error.message }),
  });
}

// until GitHub registers a re-run, the API still reports the previous attempt
const isCurrent = (run: RunStatus | undefined, attempt: number) =>
  Boolean(run && run.attempt >= attempt);
const isDone = (run: RunStatus | undefined, attempt: number) =>
  isCurrent(run, attempt) && run?.status === "completed";

export function useLiveRun(run: SessionRun | null) {
  const live = run && run.started.mode !== "simulate" ? run : null;
  const attempt = live?.started.attempt ?? 1;
  const query = useSessionQuery({
    queryKey: queryKeys.run(live?.repo ?? "", live?.started.runId ?? 0),
    queryFn: () =>
      apiClient.runs.get(live?.repo ?? "", live?.started.runId ?? 0),
    enabled: Boolean(live),
    // a finished attempt never changes, so it is never fetched again
    staleTime: (data) => (isDone(data, attempt) ? Number.POSITIVE_INFINITY : 0),
    persistIf: (data) => isDone(data, attempt),
    refetchInterval: (data) => (isDone(data, attempt) ? false : 4_000),
  });
  const data = isCurrent(query.data, live?.started.attempt ?? 1)
    ? query.data
    : undefined;
  return { ...query, data };
}

export function useJobLog(
  repo: string,
  runId: number,
  jobId: number | null,
  enabled: boolean,
) {
  return useQuery({
    queryKey: queryKeys.jobLog(repo, runId, jobId ?? 0),
    queryFn: () => apiClient.runs.jobLog(repo, runId, jobId ?? 0),
    enabled: enabled && jobId !== null,
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

// failure reasons of a finished job; they never change, so they stay in the session cache
export function useJobAnnotations(
  repo: string,
  runId: number,
  jobId: number,
  enabled: boolean,
) {
  return useSessionQuery({
    queryKey: queryKeys.annotations(repo, runId, jobId),
    queryFn: () => apiClient.runs.jobAnnotations(repo, runId, jobId),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

// a finished GitHub run, by id; finished runs are cached for the whole session
export function useRealRun(repo: string, runId: number | undefined) {
  return useSessionQuery({
    queryKey: queryKeys.run(repo, runId ?? 0),
    queryFn: () => apiClient.runs.get(repo, runId ?? 0),
    enabled: Boolean(runId),
    staleTime: (data) =>
      data?.status === "completed" ? Number.POSITIVE_INFINITY : 0,
    persistIf: (data) => data.status === "completed",
    refetchInterval: (data) =>
      data && data.status !== "completed" ? 5_000 : false,
  });
}

// deletes temporary GitHub secrets once their run has finished, even after a reload
export function useCleanupSweeper() {
  const pending = useRunnerStore((s) => s.pendingCleanups);
  const authed = useRunnerStore((s) => Boolean(s.token));
  const updateCleanup = useRunnerStore((s) => s.updateCleanup);
  const cleanup = useMutation({
    mutationFn: (item: (typeof pending)[number]) =>
      apiClient.runs.cleanup(item.repo, item.created),
    onSuccess: (failed, item) => {
      updateCleanup(item.runId, failed);
      if (failed.length === 0) {
        toast.success("Temporary secrets deleted", {
          description: `${item.created.length} value(s) removed from ${item.repo}.`,
        });
      }
    },
  });
  const statuses = useQueries({
    queries: pending.map((item) => ({
      queryKey: queryKeys.run(item.repo, item.runId),
      queryFn: () => apiClient.runs.get(item.repo, item.runId),
      enabled: authed,
      refetchInterval: 10_000,
    })),
  });
  const ready = pending.filter((item, i) =>
    isDone(statuses[i]?.data, item.attempt),
  );
  const readyKey = ready.map((r) => r.runId).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the run ids that became ready
  useEffect(() => {
    if (cleanup.isPending) return;
    const next = ready[0];
    if (next) cleanup.mutate(next);
  }, [readyKey, cleanup.isPending]);
  return pending;
}
