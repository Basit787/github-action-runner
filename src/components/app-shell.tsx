"use client";

import {
  Delete02Icon,
  GitBranchIcon,
  GithubIcon,
  Moon02Icon,
  PlayListIcon,
  Refresh01Icon,
  Search01Icon,
  Settings02Icon,
  Sun03Icon,
  WorkflowSquare03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { motion } from "motion/react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BatchView } from "@/components/batch-view";
import { RunView } from "@/components/run-view";
import { SafetyNote } from "@/components/safety-note";
import { WorkspaceSkeleton } from "@/components/skeletons";
import { BackgroundBeams } from "@/components/ui/background-beams";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlaceholdersAndVanishInput } from "@/components/ui/placeholders-and-vanish-input";
import { TextGenerateEffect } from "@/components/ui/text-generate-effect";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { WorkflowView } from "@/components/workflow-view";
import { ApiError } from "@/lib/api-client";
import { useRepoNavigation, useRepoRouteSync } from "@/lib/repo-route";
import { runAllWorkflows } from "@/lib/run-all";
import type { Repo } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useRepoQuery } from "@/queries/repos";
import { useCleanupSweeper } from "@/queries/runs";
import { useRunnerStore } from "@/stores/runner-store";

function RepoForm({ large }: { large?: boolean }) {
  const { open: openRepo } = useRepoNavigation();
  const current = useRunnerStore((s) => s.repo);
  const [repo, setRepo] = useState(current?.name ?? "");
  const [ref, setRef] = useState(current?.ref ?? "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (repo.trim()) openRepo(repo.trim(), ref.trim() || undefined);
      }}
      className={cn(
        "flex w-full items-center gap-2",
        large && "flex-col sm:flex-row",
      )}
    >
      <div className="relative w-full">
        <HugeiconsIcon
          icon={Search01Icon}
          size={14}
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          aria-label="Repository"
          placeholder="owner/repo"
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          className={cn("pl-8", large && "h-10 text-sm")}
        />
      </div>
      <div
        className={cn("relative", large ? "w-full sm:w-44" : "w-32 shrink-0")}
      >
        <HugeiconsIcon
          icon={GitBranchIcon}
          size={14}
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          aria-label="Branch"
          placeholder="default"
          value={ref}
          onChange={(e) => setRef(e.target.value)}
          className={cn("pl-8", large && "h-10 text-sm")}
        />
      </div>
      <Button
        type="submit"
        size={large ? "lg" : "default"}
        className={cn(large && "h-10 w-full px-5 sm:w-auto")}
      >
        Open
      </Button>
    </form>
  );
}

// GitHub's new fine-grained token page, pre-filled with a name and the permissions listed above
const TOKEN_URL = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams(
  {
    name: "Workflow runner",
    description: "Run GitHub Actions workflows from the workflow runner",
    expires_in: "30",
    actions: "write",
    secrets: "write",
    actions_variables: "write",
    environments: "write",
    contents: "read",
  },
)}`;

function SettingsDialog() {
  const open = useRunnerStore((s) => s.settingsOpen);
  const setOpen = useRunnerStore((s) => s.setSettingsOpen);
  const token = useRunnerStore((s) => s.token);
  const setToken = useRunnerStore((s) => s.setToken);
  const [draft, setDraft] = useState(token);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setDraft(token);
      }}
    >
      <DialogContent className="flex flex-col gap-0 p-0 sm:max-w-md">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Optional. Everything works without a token: runs show GitHub&apos;s
            real latest results, and workflows that need secrets show &quot;No
            credentials found to run&quot;.
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="space-y-1.5">
            <Label htmlFor="token">GitHub token</Label>
            <Input
              id="token"
              type="password"
              autoComplete="off"
              placeholder="github_pat_…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Use a fine-grained token with read and write on Actions, Secrets,
              Variables and Environments, and read on Contents. Contents write
              is needed only for &quot;Enable manual runs&quot;.
            </p>
            <a
              href={TOKEN_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
            >
              Generate a token on GitHub ↗
            </a>
          </div>
          <SafetyNote compact />
        </div>
        <DialogFooter className="flex-row justify-between border-t px-5 py-3">
          <Button
            variant="destructive"
            disabled={!token}
            onClick={() => {
              setToken("");
              setDraft("");
              toast.success("Token deleted from this tab");
            }}
          >
            <HugeiconsIcon
              icon={Delete02Icon}
              size={14}
              data-icon="inline-start"
            />
            Delete token
          </Button>
          <Button
            onClick={() => {
              setToken(draft);
              setOpen(false);
            }}
          >
            Save for this tab
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Header() {
  const authed = useRunnerStore((s) => Boolean(s.token));
  const hasRepo = useRunnerStore((s) => Boolean(s.repo));
  const { close: closeRepo } = useRepoNavigation();
  const setSettingsOpen = useRunnerStore((s) => s.setSettingsOpen);
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur">
      <button
        type="button"
        onClick={closeRepo}
        className="flex shrink-0 items-center gap-2 font-semibold"
      >
        <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <HugeiconsIcon icon={WorkflowSquare03Icon} size={16} />
        </span>
        <span className="hidden text-sm sm:inline">Workflow Runner</span>
      </button>
      <div className="mx-auto w-full max-w-xl">{hasRepo && <RepoForm />}</div>
      <Tooltip>
        <TooltipTrigger
          render={
            <Badge
              variant="outline"
              className={cn(
                "hidden shrink-0 gap-1.5 sm:inline-flex",
                authed
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400",
              )}
            />
          }
        >
          <span
            className={cn(
              "size-1.5 rounded-full",
              authed ? "bg-emerald-500" : "bg-amber-500",
            )}
          />
          {authed ? "Live" : "Free"}
        </TooltipTrigger>
        <TooltipContent>
          {authed
            ? "Runs start on GitHub Actions"
            : "No token: results come from the real runs on GitHub"}
        </TooltipContent>
      </Tooltip>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Toggle theme"
        onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
      >
        <HugeiconsIcon
          icon={resolvedTheme === "dark" ? Sun03Icon : Moon02Icon}
          size={16}
        />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Settings"
        onClick={() => setSettingsOpen(true)}
      >
        <HugeiconsIcon icon={Settings02Icon} size={16} />
      </Button>
    </header>
  );
}

const EXAMPLES = [
  "owner/repo",
  "actions/checkout",
  "vercel/next.js@canary",
  "owner/repo@main  (pick a branch with @)",
  "https://github.com/owner/repo",
];

function Home() {
  const recent = useRunnerStore((s) => s.recentRepos);
  const { open: openRepo } = useRepoNavigation();
  const [value, setValue] = useState("");
  // the beams are randomised, so they render only in the browser, never during prerender
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div className="relative flex flex-1 flex-col overflow-hidden">
      {mounted && (
        <BackgroundBeams className="pointer-events-none opacity-60" />
      )}
      <div className="relative z-10 mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-8 px-4 py-16">
        <div className="space-y-3 text-center">
          <motion.div
            initial={{ scale: 0.6, opacity: 0, rotate: -12 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            transition={{ type: "spring", stiffness: 260, damping: 18 }}
            className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg"
          >
            <HugeiconsIcon icon={GithubIcon} size={24} />
          </motion.div>
          <TextGenerateEffect
            words="Run GitHub workflows, safely"
            className="text-3xl tracking-tight [&_div]:text-3xl [&_div]:leading-tight"
          />
          <p className="mx-auto max-w-lg text-sm text-muted-foreground">
            Open a repository to see each workflow as a graph. Fill in each
            environment&apos;s secrets, then run it. No token or sign-up needed.
          </p>
        </div>
        <PlaceholdersAndVanishInput
          placeholders={EXAMPLES}
          onChange={(e) => setValue(e.target.value)}
          onSubmit={(e) => {
            e.preventDefault();
            // "owner/repo@branch" picks a branch in one field
            const [name, ref] = value.trim().split("@");
            if (name) setTimeout(() => openRepo(name, ref || undefined), 450);
          }}
        />
        {recent.length > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
            Recent:
            {recent.map((r) => (
              <Button
                key={r}
                variant="outline"
                size="sm"
                onClick={() => openRepo(r)}
              >
                {r}
              </Button>
            ))}
          </div>
        )}
        <SafetyNote />
      </div>
    </div>
  );
}

function Sidebar({ repo }: { repo: Repo }) {
  const selected = useRunnerStore((s) => s.selectedFile);
  const selectWorkflow = useRunnerStore((s) => s.selectWorkflow);
  const authed = useRunnerStore((s) => Boolean(s.token));
  return (
    <aside className="isolate flex w-full shrink-0 flex-col gap-1 border-b p-3 md:w-64 md:border-r md:border-b-0">
      <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        Workflows
      </p>
      {repo.workflows.length === 0 && (
        <p className="px-2 text-xs text-muted-foreground">
          No workflows in .github/workflows.
        </p>
      )}
      {repo.workflows.map((w) => (
        <button
          key={w.file}
          type="button"
          onClick={() => selectWorkflow(w.file)}
          className="relative flex flex-col rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/60"
        >
          {(selected ?? repo.workflows[0]?.file) === w.file && (
            <motion.span
              layoutId="active-workflow"
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
              className="absolute inset-0 -z-10 rounded-md bg-muted"
            />
          )}
          <span className="truncate text-xs font-medium">{w.name}</span>
          <span className="truncate text-[11px] text-muted-foreground">
            {!authed
              ? "simulate"
              : w.dispatchable
                ? "manual run"
                : w.lastRun
                  ? "re-run latest"
                  : "enable manual runs"}{" "}
            · {w.jobs.length} jobs
          </span>
        </button>
      ))}
    </aside>
  );
}

function RepoWorkspace() {
  const query = useRepoQuery();
  const setSettingsOpen = useRunnerStore((s) => s.setSettingsOpen);
  const selected = useRunnerStore((s) => s.selectedFile);
  const activeRun = useRunnerStore(
    (s) => s.runs.find((r) => r.key === s.activeRunKey) ?? null,
  );
  const batch = useRunnerStore((s) =>
    s.batch &&
    query.data &&
    s.batch.repo === query.data.fullName &&
    s.batch.ref === query.data.ref
      ? s.batch
      : null,
  );
  const batchOpen = useRunnerStore((s) => s.batchOpen);
  const openBatch = useRunnerStore((s) => s.openBatch);

  if (query.isPending) {
    return <WorkspaceSkeleton />;
  }
  if (query.isError) {
    return (
      <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm font-medium">Could not open this repository</p>
        <p className="text-xs text-muted-foreground">{query.error.message}</p>
        <div className="flex gap-2">
          {query.error instanceof ApiError &&
            query.error.code === "RATE_LIMITED" && (
              <Button onClick={() => setSettingsOpen(true)}>
                <HugeiconsIcon
                  icon={Settings02Icon}
                  size={14}
                  data-icon="inline-start"
                />
                Add a token
              </Button>
            )}
          <Button variant="outline" onClick={() => query.refetch()}>
            <HugeiconsIcon
              icon={Refresh01Icon}
              size={14}
              data-icon="inline-start"
            />
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const repo = query.data;
  const workflow =
    repo.workflows.find((w) => w.file === (activeRun?.file ?? selected)) ??
    repo.workflows[0];

  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <Sidebar repo={repo} />
      <main className="min-w-0 flex-1 p-4 md:p-6">
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <HugeiconsIcon icon={GithubIcon} size={14} />
          <a
            className="font-medium text-foreground hover:underline"
            href={`https://github.com/${repo.fullName}`}
            target="_blank"
            rel="noreferrer"
          >
            {repo.fullName}
          </a>
          <span>·</span>
          <HugeiconsIcon icon={GitBranchIcon} size={12} />
          <span className="font-mono">{repo.ref}</span>
          <span className="font-mono">{repo.commit}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh"
            onClick={() => query.refetch()}
          >
            <HugeiconsIcon
              icon={Refresh01Icon}
              size={12}
              className={cn(query.isFetching && "animate-spin")}
            />
          </Button>
          {repo.workflows.length > 1 && (
            <Button
              size="sm"
              variant={batch?.status === "running" ? "outline" : "default"}
              className="ml-auto"
              onClick={() =>
                batch?.status === "running"
                  ? openBatch(true)
                  : runAllWorkflows(repo)
              }
            >
              <HugeiconsIcon
                icon={PlayListIcon}
                size={14}
                data-icon="inline-start"
              />
              {batch?.status === "running"
                ? `Running ${batch.items.filter((i) => ["success", "failure", "skipped"].includes(i.state)).length + 1}/${batch.items.length}`
                : `Run all ${repo.workflows.length} workflows`}
            </Button>
          )}
          {batch && batch.status !== "running" && !batchOpen && (
            <Button size="sm" variant="ghost" onClick={() => openBatch(true)}>
              Last run-all results
            </Button>
          )}
        </div>
        {!workflow ? (
          <p className="text-sm text-muted-foreground">
            This repository has no workflows.
          </p>
        ) : activeRun ? (
          <RunView key={activeRun.key} run={activeRun} workflow={workflow} />
        ) : batch && batchOpen ? (
          <BatchView batch={batch} />
        ) : (
          <WorkflowView
            key={`${repo.id}:${workflow.file}`}
            repo={repo}
            workflow={workflow}
          />
        )}
      </main>
    </div>
  );
}

function CleanupBanner() {
  const pending = useCleanupSweeper();
  const count = pending.reduce((n, p) => n + p.created.length, 0);
  if (count === 0) return null;
  return (
    <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-center text-xs text-amber-900 dark:text-amber-200">
      {count} temporary secret(s)/variable(s) will be deleted from GitHub when
      their run finishes. Keep this tab open until then.
    </div>
  );
}

export function AppShell() {
  const hasRepo = useRepoRouteSync();
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <CleanupBanner />
      {hasRepo ? <RepoWorkspace /> : <Home />}
      <SettingsDialog />
    </div>
  );
}
