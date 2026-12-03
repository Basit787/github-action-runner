"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import type { Repo, Workflow } from "@/lib/types";
import { useRunnerStore } from "@/stores/runner-store";
import { queryKeys } from "./keys";
import { useSessionQuery } from "./session-cache";

export function useRepoQuery() {
  const repo = useRunnerStore((s) => s.repo);
  const authed = useRunnerStore((s) => Boolean(s.token));
  return useSessionQuery({
    queryKey: queryKeys.repo(repo?.name ?? "", repo?.ref, authed),
    queryFn: () =>
      apiClient.repos.load({ repo: repo?.name ?? "", ref: repo?.ref }),
    enabled: Boolean(repo),
    staleTime: 5 * 60_000,
  });
}

export function useEnableManualRuns(repo: Repo) {
  const client = useQueryClient();
  const authed = useRunnerStore((s) => Boolean(s.token));
  const repoParams = useRunnerStore((s) => s.repo);
  return useMutation({
    mutationFn: (file: string) =>
      apiClient.workflows.enable({ repo: repo.fullName, ref: repo.ref, file }),
    onSuccess: (workflow: Workflow) => {
      client.setQueryData<Repo>(
        queryKeys.repo(repoParams?.name ?? "", repoParams?.ref, authed),
        (prev) =>
          prev
            ? {
                ...prev,
                workflows: prev.workflows.map((w) =>
                  w.file === workflow.file ? workflow : w,
                ),
              }
            : prev,
      );
      toast.success(`Manual runs enabled for ${workflow.file}`, {
        description: `Committed a workflow_dispatch trigger to ${repo.ref}.`,
      });
    },
    onError: (error) =>
      toast.error("Could not enable manual runs", {
        description: error.message,
      }),
  });
}

// the real result on GitHub; re-checked after a minute so a new push shows up
export function useLastRealRun(
  repo: string,
  ref: string,
  file: string,
  enabled = true,
) {
  return useSessionQuery({
    queryKey: ["last-run", repo, ref, file],
    queryFn: () => apiClient.workflows.lastRun(repo, ref, file),
    enabled,
    staleTime: 60_000,
  });
}
