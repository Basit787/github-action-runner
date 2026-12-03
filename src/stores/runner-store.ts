"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { PendingCleanup, StartedRun } from "@/lib/types";

export type SessionRun = {
  key: string;
  repo: string;
  ref: string;
  file: string;
  workflowName: string;
  startedAt: number;
  started: StartedRun;
};

export type BatchItemState =
  | "pending"
  | "starting"
  | "running"
  | "success"
  | "failure"
  | "skipped"
  | "simulated"
  | "no_credentials"
  | "cancelled";

export type BatchItem = {
  file: string;
  name: string;
  state: BatchItemState;
  runKey?: string;
  message?: string;
  startedAt?: number;
  finishedAt?: number;
};

// "run all workflows": one after another, in file order
export type Batch = {
  id: string;
  repo: string;
  ref: string;
  mode: "live" | "simulate";
  status: "running" | "done" | "cancelled";
  startedAt: number;
  finishedAt?: number;
  items: BatchItem[];
};

export type CacheEntry = { data: unknown; at: number };
const CACHE_LIMIT = 150;

type RunnerState = {
  token: string;
  recentRepos: string[];
  repo: { name: string; ref?: string } | null;
  selectedFile: string | null;
  activeRunKey: string | null;
  runs: SessionRun[];
  pendingCleanups: PendingCleanup[];
  settingsOpen: boolean;
  batch: Batch | null;
  batchOpen: boolean;
  loaderOpen: boolean;
  // GitHub responses kept for this tab, so revisits don't spend the rate limit
  cache: Record<string, CacheEntry>;

  setToken: (token: string) => void;
  openRepo: (name: string, ref?: string) => void;
  closeRepo: () => void;
  selectWorkflow: (file: string | null) => void;
  addRun: (run: SessionRun, open?: boolean) => void;
  openRun: (key: string | null) => void;
  updateCleanup: (runId: number, failed: PendingCleanup["created"]) => void;
  setSettingsOpen: (open: boolean) => void;
  startBatch: (batch: Batch) => void;
  updateBatchItem: (
    id: string,
    index: number,
    patch: Partial<BatchItem>,
  ) => void;
  finishBatch: (id: string, status: Batch["status"]) => void;
  openBatch: (open: boolean) => void;
  setLoaderOpen: (open: boolean) => void;
  cacheSet: (key: string, data: unknown, at: number) => void;
};

// persisted to sessionStorage: per tab, gone when the tab closes, never on a server
export const useRunnerStore = create<RunnerState>()(
  persist(
    (set) => ({
      token: "",
      recentRepos: [],
      repo: null,
      selectedFile: null,
      activeRunKey: null,
      runs: [],
      pendingCleanups: [],
      settingsOpen: false,
      batch: null,
      batchOpen: false,
      loaderOpen: false,
      cache: {},

      setToken: (token) => set({ token: token.trim() }),
      openRepo: (name, ref) =>
        set((s) => ({
          repo: { name, ref },
          selectedFile: null,
          activeRunKey: null,
          recentRepos: [name, ...s.recentRepos.filter((r) => r !== name)].slice(
            0,
            5,
          ),
        })),
      closeRepo: () =>
        set({ repo: null, selectedFile: null, activeRunKey: null }),
      selectWorkflow: (file) =>
        set({ selectedFile: file, activeRunKey: null, batchOpen: false }),
      addRun: (run, open = true) =>
        set((s) => ({
          runs: [run, ...s.runs],
          activeRunKey: open ? run.key : s.activeRunKey,
          pendingCleanups:
            run.started.created.length > 0
              ? [
                  ...s.pendingCleanups,
                  {
                    repo: run.repo,
                    runId: run.started.runId,
                    attempt: run.started.attempt,
                    created: run.started.created,
                  },
                ]
              : s.pendingCleanups,
        })),
      openRun: (key) => set({ activeRunKey: key }),
      updateCleanup: (runId, failed) =>
        set((s) => ({
          pendingCleanups: failed.length
            ? s.pendingCleanups.map((p) =>
                p.runId === runId ? { ...p, created: failed } : p,
              )
            : s.pendingCleanups.filter((p) => p.runId !== runId),
        })),
      setSettingsOpen: (open) => set({ settingsOpen: open }),
      startBatch: (batch) =>
        set({ batch, batchOpen: true, activeRunKey: null }),
      updateBatchItem: (id, index, patch) =>
        set((s) =>
          s.batch?.id === id
            ? {
                batch: {
                  ...s.batch,
                  items: s.batch.items.map((item, i) =>
                    i === index ? { ...item, ...patch } : item,
                  ),
                },
              }
            : {},
        ),
      finishBatch: (id, status) =>
        set((s) =>
          s.batch?.id === id
            ? {
                loaderOpen: false,
                batch: {
                  ...s.batch,
                  status,
                  finishedAt: Date.now(),
                  items: s.batch.items.map((item) =>
                    item.state === "pending"
                      ? { ...item, state: "cancelled" }
                      : item,
                  ),
                },
              }
            : {},
        ),
      openBatch: (open) => set({ batchOpen: open, activeRunKey: null }),
      setLoaderOpen: (open) => set({ loaderOpen: open }),
      cacheSet: (key, data, at) =>
        set((s) => {
          if (s.cache[key]?.at === at) return s;
          const entries = Object.entries({ ...s.cache, [key]: { data, at } });
          // keep the newest entries so sessionStorage stays small
          entries.sort((a, b) => b[1].at - a[1].at);
          return { cache: Object.fromEntries(entries.slice(0, CACHE_LIMIT)) };
        }),
    }),
    {
      name: "workflow-runner",
      storage: createJSONStorage(() => sessionStorage),
      partialize: (s) => ({
        token: s.token,
        recentRepos: s.recentRepos,
        pendingCleanups: s.pendingCleanups,
        repo: s.repo,
        selectedFile: s.selectedFile,
        runs: s.runs.slice(0, 50),
        batch: s.batch,
        batchOpen: s.batchOpen,
        cache: s.cache,
      }),
      // a run-all loop lives in the page; after a reload it is gone, so say so instead of showing it as running
      merge: (persisted, current) => {
        const saved = persisted as Partial<RunnerState>;
        const batch = saved.batch;
        if (batch?.status === "running") {
          saved.batch = {
            ...batch,
            status: "cancelled",
            finishedAt: Date.now(),
            items: batch.items.map((item) =>
              ["pending", "starting", "running"].includes(item.state)
                ? {
                    ...item,
                    state: "cancelled",
                    message:
                      "Interrupted by a page reload. A run already started keeps going on GitHub.",
                  }
                : item,
            ),
          };
        }
        return { ...current, ...saved };
      },
    },
  ),
);
