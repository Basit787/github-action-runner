"use client";

import {
  GitBranchIcon,
  InformationCircleIcon,
  PlayIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import { SafetyNote } from "@/components/safety-note";
import { StepsLoader } from "@/components/steps-loader";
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
import { Separator } from "@/components/ui/separator";
import { envTone } from "@/components/workflow-graph";
import type { Repo, Workflow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useEnableManualRuns } from "@/queries/repos";
import { useStartRun } from "@/queries/runs";
import { useRunnerStore } from "@/stores/runner-store";

const selectClass =
  "h-8 w-full rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 dark:bg-input/30";

type Values = Record<string, Record<string, string>>;

// what POST /api/runs does, in order; shown while it is in flight
const START_STEPS = [
  { text: "Reading the workflow from GitHub" },
  { text: "Checking which values GitHub already has" },
  { text: "Encrypting your secrets with GitHub's public key" },
  { text: "Saving temporary environment secrets" },
  { text: "Starting the run on GitHub Actions" },
  { text: "Waiting for GitHub to assign a run id" },
];

const setIn = (
  values: Values,
  scope: string,
  name: string,
  value: string,
): Values => ({
  ...values,
  [scope]: { ...values[scope], [name]: value },
});

function TriggerNote({
  repo,
  workflow,
  authed,
}: {
  repo: Repo;
  workflow: Workflow;
  authed: boolean;
}) {
  const enable = useEnableManualRuns(repo);
  const last = workflow.lastRun;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3 text-xs">
      <div className="flex items-center gap-2 font-medium">
        <HugeiconsIcon icon={InformationCircleIcon} size={14} />
        Runs only on {workflow.events.join(", ") || "its own triggers"}
      </div>
      {last ? (
        <p className="text-muted-foreground">
          GitHub can&apos;t start it fresh, so a run re-runs the latest one:{" "}
          <a
            className="text-primary hover:underline"
            href={last.htmlUrl}
            target="_blank"
            rel="noreferrer"
          >
            #{last.id}
          </a>{" "}
          ({last.event}, commit <code className="font-mono">{last.commit}</code>
          ). It replays that commit&apos;s code.
        </p>
      ) : (
        <p className="text-muted-foreground">
          It has never run on {repo.ref}, so there is nothing to re-run yet.
        </p>
      )}
      <p className="text-muted-foreground">
        Or enable manual runs: this commits a{" "}
        <code className="font-mono">workflow_dispatch:</code> trigger to{" "}
        <code className="font-mono">{workflow.file}</code> on {repo.ref}. It
        needs Contents write access.
      </p>
      <Button
        size="sm"
        variant="outline"
        className="self-start"
        disabled={!authed || enable.isPending}
        onClick={() => enable.mutate(workflow.file)}
      >
        {enable.isPending ? "Committing…" : "Enable manual runs"}
      </Button>
    </div>
  );
}

function ConfigureForm({
  repo,
  workflow,
  onDone,
}: {
  repo: Repo;
  workflow: Workflow;
  onDone: () => void;
}) {
  const authed = useRunnerStore((s) => Boolean(s.token));
  const addRun = useRunnerStore((s) => s.addRun);
  const start = useStartRun(workflow);
  const [inputs, setInputs] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      workflow.inputs.map((i) => [i.name, i.default ?? i.options?.[0] ?? ""]),
    ),
  );
  const [secrets, setSecrets] = useState<Values>({});
  const [vars, setVars] = useState<Values>({});

  const missing = workflow.inputs.filter((i) => i.required && !inputs[i.name]);
  const runnable =
    !authed || workflow.dispatchable || workflow.lastRun !== null;
  const label = !authed
    ? "Run workflow"
    : workflow.dispatchable
      ? "Run workflow"
      : "Re-run latest run";

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!authed) {
      const provided = [...Object.values(secrets), ...Object.values(vars)]
        .flatMap((scope) => Object.entries(scope))
        .filter(([, value]) => value)
        .map(([name]) => name);
      addRun({
        key: `sim-${Date.now()}`,
        repo: repo.fullName,
        ref: repo.ref,
        file: workflow.file,
        workflowName: workflow.name,
        startedAt: Date.now(),
        started: {
          runId: 0,
          attempt: 1,
          mode: "simulate",
          htmlUrl: "",
          created: [],
          provided,
        },
      });
      onDone();
      return;
    }
    start.mutate(
      {
        repo: repo.fullName,
        ref: repo.ref,
        file: workflow.file,
        inputs,
        secrets,
        vars,
      },
      { onSuccess: onDone },
    );
  }

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <StepsLoader
        open={start.isPending}
        steps={START_STEPS}
        interval={900}
        title={`Starting ${workflow.name}`}
      />
      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {!authed && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-900 dark:text-amber-200">
            <span className="font-medium">Free mode.</span> Shows the real
            result of this workflow&apos;s latest run on GitHub, job by job and
            step by step. If it has never run there and needs secrets, it shows
            &quot;No credentials found to run&quot; instead of a pass.
          </div>
        )}
        {authed && !workflow.dispatchable && (
          <TriggerNote repo={repo} workflow={workflow} authed={authed} />
        )}

        <div className="space-y-1.5">
          <Label>Use workflow from</Label>
          <div className="flex h-8 items-center gap-2 rounded-md border bg-muted/40 px-2 text-xs">
            <HugeiconsIcon icon={GitBranchIcon} size={14} />
            <span className="font-mono">{repo.ref}</span>
            <span className="text-muted-foreground">· {repo.commit}</span>
          </div>
        </div>

        {workflow.inputs.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              Inputs
            </h3>
            {workflow.inputs.map((input) => (
              <div key={input.name} className="space-y-1.5">
                <Label htmlFor={`input-${input.name}`}>
                  {input.description || input.name}
                  {input.required && (
                    <span className="text-destructive">*</span>
                  )}
                </Label>
                {input.options ? (
                  <select
                    id={`input-${input.name}`}
                    className={selectClass}
                    value={inputs[input.name] ?? ""}
                    onChange={(e) =>
                      setInputs({ ...inputs, [input.name]: e.target.value })
                    }
                  >
                    {input.options.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={`input-${input.name}`}
                    placeholder={input.name}
                    value={inputs[input.name] ?? ""}
                    onChange={(e) =>
                      setInputs({ ...inputs, [input.name]: e.target.value })
                    }
                  />
                )}
              </div>
            ))}
          </section>
        )}

        {workflow.environments.map((group) => {
          const scope = group.name ?? "";
          const fields = [
            ...group.secrets.map((name) => ({ kind: "secret" as const, name })),
            ...group.vars.map((name) => ({ kind: "variable" as const, name })),
          ];
          return (
            <section key={scope} className="space-y-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-sm font-medium">
                  {group.name ? (
                    <>
                      Environment
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-xs",
                          envTone(workflow, group.name),
                        )}
                      >
                        {group.name}
                      </span>
                    </>
                  ) : (
                    "Repository secrets & variables"
                  )}
                </h3>
                <span className="truncate text-[11px] text-muted-foreground">
                  {group.jobs.join(", ")}
                </span>
              </div>
              {fields.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No secrets or variables referenced.
                </p>
              ) : (
                fields.map(({ kind, name }) => {
                  const saved = (
                    kind === "secret"
                      ? group.existingSecrets
                      : group.existingVars
                  ).includes(name);
                  const values = kind === "secret" ? secrets : vars;
                  const setValues = kind === "secret" ? setSecrets : setVars;
                  const id = `${scope}-${kind}-${name}`;
                  return (
                    <div key={id} className="space-y-1.5">
                      <Label htmlFor={id} className="flex items-center gap-1.5">
                        <span className="font-mono">{name}</span>
                        <Badge
                          variant={kind === "secret" ? "secondary" : "outline"}
                        >
                          {kind}
                        </Badge>
                        {saved && (
                          <Badge variant="outline">saved in GitHub</Badge>
                        )}
                      </Label>
                      <Input
                        id={id}
                        type={kind === "secret" ? "password" : "text"}
                        autoComplete="off"
                        placeholder={
                          saved
                            ? "Leave blank to use the saved value"
                            : "Optional"
                        }
                        value={values[scope]?.[name] ?? ""}
                        onChange={(e) =>
                          setValues(setIn(values, scope, name, e.target.value))
                        }
                      />
                    </div>
                  );
                })
              )}
            </section>
          );
        })}

        <SafetyNote compact />
      </div>
      <Separator />
      <DialogFooter className="flex-row justify-end px-5 py-3">
        <Button
          type="submit"
          disabled={start.isPending || !runnable || missing.length > 0}
        >
          <HugeiconsIcon icon={PlayIcon} size={14} data-icon="inline-start" />
          {start.isPending ? "Starting…" : label}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function RunDialog({
  repo,
  workflow,
  open,
  onOpenChange,
}: {
  repo: Repo;
  workflow: Workflow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const authed = useRunnerStore((s) => Boolean(s.token));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="border-b px-5 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            Run workflow
            {!authed && <Badge variant="secondary">Free</Badge>}
          </DialogTitle>
          <DialogDescription>
            {workflow.name} · <span className="font-mono">{workflow.file}</span>
          </DialogDescription>
        </DialogHeader>
        {/* remount on open so typed secrets never linger between runs */}
        {open && (
          <ConfigureForm
            key={`${repo.id}:${workflow.file}`}
            repo={repo}
            workflow={workflow}
            onDone={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
