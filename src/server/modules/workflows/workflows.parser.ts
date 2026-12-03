import { parse } from "yaml";
import type {
  EnvironmentGroup,
  Workflow,
  WorkflowInput,
  WorkflowJob,
  WorkflowStep,
} from "@/lib/types";

const SECRET_RE = /\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g;
const VAR_RE = /\bvars\.([A-Za-z_][A-Za-z0-9_]*)/g;

type RawJob = {
  name?: string;
  environment?: string | { name?: string };
  [key: string]: unknown;
};

function eventNames(on: unknown): string[] {
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  if (on && typeof on === "object") return Object.keys(on);
  return [];
}

function dispatchInputs(on: unknown): WorkflowInput[] {
  if (!on || typeof on !== "object" || Array.isArray(on)) return [];
  const dispatch = (on as Record<string, { inputs?: Record<string, unknown> }>)
    .workflow_dispatch;
  const inputs = dispatch?.inputs ?? {};
  return Object.entries(inputs).map(([name, raw]) => {
    const spec = (raw ?? {}) as Record<string, unknown>;
    return {
      name,
      description: spec.description ? String(spec.description) : undefined,
      required: spec.required === true,
      default: spec.default === undefined ? undefined : String(spec.default),
      options: Array.isArray(spec.options)
        ? spec.options.map(String)
        : undefined,
    };
  });
}

function refs(text: string, re: RegExp): string[] {
  return [...new Set([...text.matchAll(re)].map((m) => m[1]))];
}

function jobSteps(raw: unknown): WorkflowStep[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, index) => {
    const step = (item ?? {}) as Record<string, unknown>;
    const run = typeof step.run === "string" ? step.run.trim() : undefined;
    const uses = typeof step.uses === "string" ? step.uses : undefined;
    const name = step.name
      ? String(step.name)
      : uses
        ? `Run ${uses}`
        : run
          ? `Run ${run.split("\n")[0]}`
          : `Step ${index + 1}`;
    return { name, run, uses };
  });
}

function environmentOf(job: RawJob): string | null {
  const env = job.environment;
  if (typeof env === "string") return env;
  if (env && typeof env === "object" && env.name) return String(env.name);
  return null;
}

export function parseWorkflow(file: string, source: string): Workflow {
  const doc = (parse(source) ?? {}) as Record<string, unknown>;
  const rawJobs = (doc.jobs ?? {}) as Record<string, RawJob>;
  // workflow-level env/defaults are visible to every job
  const shared = JSON.stringify({ env: doc.env, defaults: doc.defaults });

  const jobs: WorkflowJob[] = [];
  const groups = new Map<string | null, EnvironmentGroup>();

  for (const [id, job] of Object.entries(rawJobs)) {
    const environment = environmentOf(job);
    const needs = job.needs;
    jobs.push({
      id,
      name: job.name ? String(job.name) : id,
      environment,
      needs: Array.isArray(needs)
        ? needs.map(String)
        : needs
          ? [String(needs)]
          : [],
      steps: jobSteps(job.steps),
      secrets: refs(JSON.stringify(job), SECRET_RE),
    });

    const text = shared + JSON.stringify(job);
    const group = groups.get(environment) ?? {
      name: environment,
      jobs: [],
      secrets: [],
      vars: [],
      existingSecrets: [],
      existingVars: [],
    };
    group.jobs.push(id);
    group.secrets = [...new Set([...group.secrets, ...refs(text, SECRET_RE)])];
    group.vars = [...new Set([...group.vars, ...refs(text, VAR_RE)])];
    groups.set(environment, group);
  }

  const environments = [...groups.values()].sort((a, b) =>
    a.name === null ? -1 : b.name === null ? 1 : a.name.localeCompare(b.name),
  );

  const events = eventNames(doc.on);
  return {
    file,
    name: doc.name ? String(doc.name) : file,
    events,
    dispatchable: events.includes("workflow_dispatch"),
    lastRun: null,
    jobs,
    inputs: dispatchInputs(doc.on),
    environments,
  };
}

export function invalidWorkflow(file: string): Workflow {
  return {
    file,
    name: `${file} (invalid YAML)`,
    events: [],
    dispatchable: false,
    lastRun: null,
    jobs: [],
    inputs: [],
    environments: [],
  };
}
