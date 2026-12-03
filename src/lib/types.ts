export type WorkflowInput = {
  name: string;
  description?: string;
  required: boolean;
  default?: string;
  options?: string[];
};

export type EnvironmentGroup = {
  // null means repository-level secrets/vars used by jobs without an `environment:`
  name: string | null;
  jobs: string[];
  secrets: string[];
  vars: string[];
  // names GitHub already has for this scope (environment, repository or organization)
  existingSecrets: string[];
  existingVars: string[];
};

export type WorkflowStep = {
  name: string;
  run?: string;
  uses?: string;
};

export type WorkflowJob = {
  id: string;
  name: string;
  environment: string | null;
  needs: string[];
  steps: WorkflowStep[];
  secrets: string[];
};

export type Workflow = {
  file: string;
  name: string;
  events: string[];
  dispatchable: boolean;
  // latest run on the branch; push/pull_request workflows can only be re-run from here
  lastRun: LastRun | null;
  jobs: WorkflowJob[];
  inputs: WorkflowInput[];
  environments: EnvironmentGroup[];
};

export type LastRun = {
  id: number;
  event: string;
  commit: string;
  attempt: number;
  htmlUrl: string;
  status: string;
  conclusion: string | null;
  createdAt: string;
};

export type Repo = {
  id: string;
  fullName: string;
  ref: string;
  commit: string;
  workflows: Workflow[];
};

export type RunRequest = {
  repo: string;
  ref: string;
  file: string;
  inputs: Record<string, string>;
  // keyed by environment name, "" for repository-level values
  secrets: Record<string, Record<string, string>>;
  vars: Record<string, Record<string, string>>;
};

export type TempItem = {
  kind: "secret" | "variable" | "environment";
  // environment name, "" for repository level
  scope: string;
  name: string;
};

export type StartedRun = {
  runId: number;
  // a re-run keeps the run id; only this attempt counts as the new run
  attempt: number;
  // simulate: no token, so the run is played back in the browser from the parsed workflow
  // local: no token, so it runs in a Vercel Sandbox; `sandbox` names it
  mode: "dispatch" | "rerun" | "simulate" | "local";
  sandbox?: string;
  // simulate only: names the user filled in, shown masked in the simulated logs
  provided?: string[];
  htmlUrl: string;
  created: TempItem[];
};

export type RunStep = {
  number: number;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
};

export type JobAnnotation = {
  path: string | null;
  line: number | null;
  url: string | null;
  level: string;
  title: string | null;
  message: string;
};

export type RunJob = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  steps: RunStep[];
};

export type RunStatus = {
  id: number;
  attempt: number;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  jobs: RunJob[];
  // local runs only: each job's log, by job id
  logs?: Record<string, string>;
};

export type PendingCleanup = {
  repo: string;
  runId: number;
  attempt: number;
  created: TempItem[];
};

export type ApiErrorBody = {
  code: string;
  message: string;
  details?: unknown;
};

export type ApiSuccess<T> = { success: true; data: T };
export type ApiFailure = { success: false; error: ApiErrorBody };
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
