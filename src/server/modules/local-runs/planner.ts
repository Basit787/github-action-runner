import { parse } from "yaml";
import { type Context, condition, resolve, toText } from "./expressions";

export const WR = "/tmp/wr";

type Values = Record<string, Record<string, string>>;
type RawStep = Record<string, unknown>;
type RawJob = Record<string, unknown>;

export type PlanInput = {
  repo: string;
  ref: string;
  sha: string;
  file: string;
  inputs: Record<string, string>;
  secrets: Values;
  vars: Values;
  nonce: string;
};

// what the status endpoint needs to read the log back; never holds secret values
export type PlanMeta = {
  nonce: string;
  repo: string;
  ref: string;
  sha: string;
  file: string;
  workflowName: string;
  startedAt: string;
  jobs: { name: string; steps: string[] }[];
};

type Blocked = { conclusion: "no_credentials" | "unsupported"; reason: string };

type Step = {
  name: string;
  ifOk: boolean;
  ifFailed: boolean;
  continueOnError: boolean;
  env: Record<string, string>;
  cwd?: string;
  // shell text run inside the step; user `run:` bodies live in their own file
  script: string;
  body?: string;
};

type Job = {
  key: string;
  name: string;
  needs: string[];
  ifOk: boolean;
  ifFailed: boolean;
  env: Record<string, string>;
  steps: Step[];
  blocked?: Blocked;
};

const q = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;
// a double-quoted shell string in which secret placeholders become env lookups
const dq = (v: string) =>
  `"${v.replace(/[\\"$`]/g, "\\$&").replace(/__WR_S_(\d+)__/g, (_, n) => `\${WR_S_${n}}`)}"`;
const isName = (v: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(v);
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const SECRET_RE = /\bsecrets\.([A-Za-z_][A-Za-z0-9_]*)/g;

function events(on: unknown): string[] {
  if (typeof on === "string") return [on];
  if (Array.isArray(on)) return on.map(String);
  return Object.keys(record(on));
}

// every combination of a job's matrix, with include/exclude applied as GitHub does
function expandMatrix(
  raw: unknown,
  ctx: Context,
): Record<string, unknown>[] | null {
  const matrix = resolve(raw, ctx);
  if (matrix === undefined || matrix === null) return [{}];
  if (typeof matrix !== "object" || Array.isArray(matrix)) return null;
  const m = matrix as Record<string, unknown>;
  const keys = Object.keys(m).filter((k) => k !== "include" && k !== "exclude");
  let combos: Record<string, unknown>[] = [{}];
  for (const key of keys) {
    const values = m[key];
    if (!Array.isArray(values)) return null;
    combos = combos.flatMap((c) => values.map((v) => ({ ...c, [key]: v })));
  }
  if (keys.length === 0) combos = [];
  const matches = (c: Record<string, unknown>, item: Record<string, unknown>) =>
    Object.entries(item).every(
      ([k, v]) => JSON.stringify(c[k]) === JSON.stringify(v),
    );
  const exclude = Array.isArray(m.exclude) ? m.exclude.map(record) : [];
  combos = combos.filter((c) => !exclude.some((e) => matches(c, e)));
  const include = Array.isArray(m.include) ? m.include.map(record) : [];
  for (const item of include) {
    const original = Object.fromEntries(
      Object.entries(item).filter(([k]) => keys.includes(k)),
    );
    const targets = keys.length
      ? combos.filter((c) => matches(c, original))
      : [];
    if (targets.length && Object.keys(original).length === keys.length) {
      for (const t of targets) Object.assign(t, item);
    } else if (targets.length && Object.keys(original).length > 0) {
      for (const t of targets) Object.assign(t, item);
    } else {
      combos.push({ ...item });
    }
  }
  return combos.length ? combos : [{}];
}

function order(jobs: Record<string, RawJob>): string[] {
  const done: string[] = [];
  const visit = (key: string, path: Set<string>) => {
    if (done.includes(key) || path.has(key) || !jobs[key]) return;
    path.add(key);
    for (const need of needsOf(jobs[key])) visit(need, path);
    done.push(key);
  };
  for (const key of Object.keys(jobs)) visit(key, new Set());
  return done;
}

const needsOf = (job: RawJob): string[] =>
  typeof job.needs === "string"
    ? [job.needs]
    : Array.isArray(job.needs)
      ? job.needs.map(String)
      : [];

// a `uses:` step as shell, or why it can't run outside GitHub
function action(
  uses: string,
  w: Record<string, unknown>,
): { script: string } | { unsupported: string } {
  const [name] = uses.toLowerCase().split("@");
  const s = (k: string) => toText(w[k]);
  switch (name) {
    case "actions/checkout": {
      if (s("repository") || s("path"))
        return { unsupported: `${uses} with another repository or path` };
      const lines = [`echo "Repository already cloned at $GITHUB_SHA"`];
      if (s("fetch-depth") === "0")
        lines.push("git fetch --unshallow -q 2>/dev/null || true");
      if (s("submodules") && s("submodules") !== "false")
        lines.push("git submodule update --init --recursive");
      if (s("lfs") === "true") lines.push("git lfs pull");
      return { script: lines.join("\n") };
    }
    case "actions/setup-node":
      return {
        script: `wr_node ${q(s("node-version") || (s("node-version-file") ? `@${s("node-version-file")}` : ""))}`,
      };
    case "pnpm/action-setup":
      return {
        script: [
          `wr_pnpm ${q(s("version"))}`,
          s("run_install") && s("run_install") !== "false"
            ? "pnpm install"
            : "",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    case "oven-sh/setup-bun":
      return {
        script: `curl -fsSL https://bun.sh/install | bash ${s("bun-version") ? `-s ${q(`bun-v${s("bun-version")}`)}` : ""}\necho "$HOME/.bun/bin" >> "$GITHUB_PATH"`,
      };
    case "actions/setup-python":
      return {
        script: `python3 --version\n${s("python-version") ? `echo ${q(`Requested Python ${s("python-version")}; using the sandbox's Python`)}` : ""}`,
      };
    case "actions/cache":
    case "actions/cache/restore":
    case "actions/cache/save":
    case "actions/upload-artifact":
      return {
        script: `echo ${q(`${uses} only stores files on GitHub; nothing to do here`)}`,
      };
    default:
      return { unsupported: uses };
  }
}

function shellCommand(shell: string, file: string): string | null {
  const s = shell.trim();
  if (!s || s === "bash") return `bash --noprofile --norc -eo pipefail ${file}`;
  if (s === "sh") return `sh -e ${file}`;
  if (s === "python") return `python3 ${file}`;
  if (/^(pwsh|powershell|cmd)\b/.test(s)) return null;
  return s.includes("{0}") ? s.replace("{0}", file) : `${s} ${file}`;
}

export function planRun(source: string, input: PlanInput) {
  const doc = record(parse(source));
  const rawJobs = record(doc.jobs) as Record<string, RawJob>;
  const on = events(doc.on ?? doc.true);
  const event = on.includes("push")
    ? "push"
    : on.includes("workflow_dispatch")
      ? "workflow_dispatch"
      : (on[0] ?? "push");
  const owner = input.repo.split("/")[0];

  // each provided secret gets an opaque env name; scripts only ever see placeholders
  const secretEnv: Record<string, string> = {};
  const secretKey = new Map<string, string>();
  for (const [scope, values] of Object.entries(input.secrets)) {
    for (const [name, value] of Object.entries(values)) {
      if (!value) continue;
      const n = String(secretKey.size);
      secretKey.set(`${scope}\0${name}`, n);
      secretEnv[`WR_S_${n}`] = value;
    }
  }

  const github = {
    event_name: event,
    ref: `refs/heads/${input.ref}`,
    ref_name: input.ref,
    ref_type: "branch",
    sha: input.sha,
    repository: input.repo,
    repository_owner: owner,
    actor: owner,
    workspace: "$GITHUB_WORKSPACE",
    server_url: "https://github.com",
    api_url: "https://api.github.com",
    run_id: "0",
    run_number: "1",
    run_attempt: "1",
    workflow: toText(doc.name) || input.file,
    head_ref: "",
    base_ref: "",
    token: "",
    event: { inputs: input.inputs },
  };

  const jobs: Job[] = [];
  for (const key of order(rawJobs)) {
    const raw = rawJobs[key];
    const envNameRaw = raw.environment;
    const scopeCtx: Context = {
      github,
      inputs: input.inputs,
      vars: {},
      secrets: {},
      env: {},
      matrix: {},
      runner: { os: "Linux", arch: "X64", temp: "$RUNNER_TEMP" },
      needs: {},
      steps: {},
      strategy: {},
      job: {},
    };
    const combos = expandMatrix(record(raw.strategy).matrix, scopeCtx);

    for (const matrix of combos ?? [{}]) {
      const envName = toText(
        resolve(
          typeof envNameRaw === "object" ? record(envNameRaw).name : envNameRaw,
          { ...scopeCtx, matrix },
        ),
      );
      const scopes = envName ? ["", envName] : [""];
      const secrets: Record<string, string> = { GITHUB_TOKEN: "" };
      const vars: Record<string, string> = {};
      for (const scope of scopes) {
        for (const [name] of Object.entries(input.secrets[scope] ?? {})) {
          const n = secretKey.get(`${scope}\0${name}`);
          if (n !== undefined) secrets[name] = `__WR_S_${n}__`;
        }
        Object.assign(vars, input.vars[scope] ?? {});
      }
      const ctx: Context = { ...scopeCtx, matrix, secrets, vars };
      ctx.env = Object.fromEntries(
        Object.entries({ ...record(doc.env), ...record(raw.env) }).map(
          ([k, v]) => [k, toText(resolve(v, ctx))],
        ),
      );

      const values = Object.values(matrix).map(toText);
      const name = raw.name
        ? toText(resolve(raw.name, ctx))
        : values.length
          ? `${key} (${values.join(", ")})`
          : key;
      const { ifOk, ifFailed } = condition(raw.if, ctx);

      const runsOn = toText(resolve(raw["runs-on"], ctx)).toLowerCase();
      const missing = [
        ...new Set(
          [...JSON.stringify(raw).matchAll(SECRET_RE)].map((m) => m[1]),
        ),
      ].filter((s) => !(s in secrets) && s !== "GITHUB_TOKEN");
      const rawSteps = Array.isArray(raw.steps) ? (raw.steps as RawStep[]) : [];
      const unsupported = rawSteps
        .map((st) =>
          typeof st.uses === "string" ? action(st.uses, record(st.with)) : null,
        )
        .flatMap((a) => (a && "unsupported" in a ? [a.unsupported] : []));

      let blocked: Blocked | undefined;
      if (combos === null)
        blocked = {
          conclusion: "unsupported",
          reason:
            "Its matrix is built at run time, which can't be worked out locally.",
        };
      else if (raw.uses)
        blocked = {
          conclusion: "unsupported",
          reason: `Calls the reusable workflow ${toText(raw.uses)}, which only runs on GitHub.`,
        };
      else if (missing.length)
        blocked = {
          conclusion: "no_credentials",
          reason: `No credentials found to run: needs ${missing.join(", ")}. Enter them in the run dialog to run this job.`,
        };
      else if (/windows|macos|self-hosted/.test(runsOn))
        blocked = {
          conclusion: "unsupported",
          reason: `Runs on ${runsOn}; only Linux runners can run locally.`,
        };
      else if (raw.container || raw.services)
        blocked = {
          conclusion: "unsupported",
          reason:
            "Uses a job container or service containers, which need Docker.",
        };
      else if (unsupported.length)
        blocked = {
          conclusion: "unsupported",
          reason: `Uses ${unsupported.join(", ")}, which can only run on GitHub.`,
        };

      const defaults = record(record(record(raw.defaults).run));
      const docDefaults = record(record(record(doc.defaults).run));
      const steps: Step[] = rawSteps.map((st, index) => {
        const stepCtx: Context = { ...ctx, env: { ...(ctx.env as object) } };
        const env = Object.fromEntries(
          Object.entries(record(st.env)).map(([k, v]) => [
            k,
            toText(resolve(v, stepCtx)),
          ]),
        );
        stepCtx.env = { ...(ctx.env as Record<string, string>), ...env };
        const cond = condition(st.if, stepCtx);
        const uses = typeof st.uses === "string" ? st.uses : null;
        const label = st.name
          ? toText(resolve(st.name, stepCtx))
          : uses
            ? `Run ${uses}`
            : `Run ${toText(st.run).split("\n")[0]}`;
        const cwd =
          toText(
            resolve(
              st["working-directory"] ??
                defaults["working-directory"] ??
                docDefaults["working-directory"],
              stepCtx,
            ),
          ) || undefined;
        const base = {
          name: label,
          ...cond,
          continueOnError:
            toText(resolve(st["continue-on-error"], stepCtx)) === "true",
          env,
          cwd,
        };
        if (uses) {
          const withValues = Object.fromEntries(
            Object.entries(record(st.with)).map(([k, v]) => [
              k,
              resolve(v, stepCtx),
            ]),
          );
          const a = action(uses, withValues);
          return { ...base, script: "script" in a ? a.script : "exit 1" };
        }
        const shell = toText(st.shell ?? defaults.shell ?? docDefaults.shell);
        const file = `"$RUNNER_TEMP/step-${index}.sh"`;
        const command = shellCommand(shell, file);
        return {
          ...base,
          body: toText(resolve(st.run, stepCtx)),
          script: command
            ? `node "$WR/fill.js" "$WR/jobs/${jobs.length}-${index}.body" ${file} && ${command}`
            : `echo "##[error]The ${shell} shell is not available locally"; exit 1`,
        };
      });

      jobs.push({
        key,
        name,
        needs: needsOf(raw),
        ifOk,
        ifFailed,
        env: ctx.env as Record<string, string>,
        steps,
        blocked,
      });
    }
  }

  return {
    meta: meta(doc, input, jobs),
    files: files(jobs, input),
    env: secretEnv,
  };
}

function meta(
  doc: Record<string, unknown>,
  input: PlanInput,
  jobs: Job[],
): PlanMeta {
  return {
    nonce: input.nonce,
    repo: input.repo,
    ref: input.ref,
    sha: input.sha,
    file: input.file,
    workflowName: toText(doc.name) || input.file,
    startedAt: new Date().toISOString(),
    jobs: jobs.map((j) => ({
      name: j.name,
      steps: ["Set up job", ...j.steps.map((s) => s.name), "Complete job"],
    })),
  };
}

function files(jobs: Job[], input: PlanInput): Record<string, string> {
  const out: Record<string, string> = {};
  const mark = (...parts: (string | number)[]) =>
    `echo "::wr-${input.nonce}::${parts.join("::")}"`;
  const exports = (env: Record<string, string>) =>
    Object.entries(env)
      .filter(([k]) => isName(k))
      .map(([k, v]) => `export ${k}=${dq(v)}`)
      .join("\n");

  const lines: string[] = [
    "#!/bin/bash",
    `WR=${WR}`,
    `cd "$(git rev-parse --show-toplevel 2>/dev/null || pwd)"`,
    `export GITHUB_WORKSPACE="$PWD" CI=true GITHUB_ACTIONS=true RUNNER_OS=Linux RUNNER_ARCH=X64`,
    `export GITHUB_SHA=${q(input.sha)} GITHUB_REF=${q(`refs/heads/${input.ref}`)} GITHUB_REF_NAME=${q(input.ref)} GITHUB_REPOSITORY=${q(input.repo)} GITHUB_RUN_ID=0 GITHUB_RUN_NUMBER=1`,
    `wr_node() {
  local want="$1"
  if [ "\${want#@}" != "$want" ]; then want=$(tr -d 'v \\r\\n' < "\${want#@}" 2>/dev/null); fi
  want="\${want%.x}"; want="\${want#v}"
  case "$want" in lts/*|lts|node|latest|"*") want=lts ;; esac
  if [ -z "$want" ]; then node --version; return 0; fi
  local cur; cur=$(node --version 2>/dev/null | tr -d v)
  case "$cur" in "$want"|"$want".*) echo "Node $cur is already installed"; return 0 ;; esac
  echo "Installing Node $want"
  { npx -y n "$want" || sudo -E env "PATH=$PATH" npx -y n "$want"; } || return 1
  echo /usr/local/bin >> "$GITHUB_PATH"
  /usr/local/bin/node --version
}`,
    `wr_pnpm() {
  local v="$1"
  if [ -z "$v" ]; then v=$(node -p "((require('./package.json').packageManager||'').match(/^pnpm@([^+]+)/)||[])[1]||''" 2>/dev/null); fi
  local spec="pnpm\${v:+@$v}"
  echo "Installing $spec"
  npm install -g "$spec" >/dev/null 2>&1 || sudo -E env "PATH=$PATH" npm install -g "$spec" || return 1
  pnpm --version
}`,
    "declare -A R",
  ];

  jobs.forEach((job, j) => {
    const last = job.steps.length + 1;
    lines.push(mark("job", j, "start"));
    if (job.blocked) {
      lines.push(
        mark("step", j, 0, "start"),
        `echo ${q(`##[error]${job.blocked.reason}`)}`,
        mark("step", j, 0, "end", job.blocked.conclusion),
        ...job.steps.map((_, k) => mark("step", j, k + 1, "end", "skipped")),
        mark("step", j, last, "end", "skipped"),
        mark("job", j, "end", job.blocked.conclusion),
        `R[${q(job.key)}]=failure`,
      );
      return;
    }
    const needsOk = job.needs.length
      ? job.needs
          .map((n) => `[ "\${R[${q(n)}]:-success}" = success ]`)
          .join(" && ")
      : "true";
    const run = `{ { ${needsOk}; } && ${job.ifOk}; } || { ! { ${needsOk}; } && ${job.ifFailed}; }`;
    lines.push(`if ${run}; then`, "(", exports(job.env));
    lines.push(
      `export RUNNER_TEMP=$(mktemp -d) GITHUB_ENV=$(mktemp) GITHUB_PATH=$(mktemp) GITHUB_OUTPUT=$(mktemp) GITHUB_STEP_SUMMARY=$(mktemp)`,
      "git reset -q --hard && git clean -fdxq",
      "FAILED=0",
      mark("step", j, 0, "start"),
      `echo "Runner: Vercel Sandbox (Linux), commit $GITHUB_SHA"`,
      mark("step", j, 0, "end", "success"),
    );
    job.steps.forEach((step, k) => {
      const n = k + 1;
      if (step.body !== undefined) out[`${WR}/jobs/${j}-${k}.body`] = step.body;
      lines.push(
        `if { [ $FAILED = 0 ] && ${step.ifOk}; } || { [ $FAILED = 1 ] && ${step.ifFailed}; }; then`,
        mark("step", j, n, "start"),
        `echo ${q(`##[group]${step.name}`)}`,
        ...(step.body !== undefined
          ? step.body.split("\n").map((l) => `echo ${q(l)}`)
          : []),
        `echo "##[endgroup]"`,
        "(",
        exports(step.env),
        step.cwd ? `cd ${dq(step.cwd)} || exit 1` : "",
        step.script,
        ")",
        "code=$?",
        `node "$WR/env.js" "$GITHUB_ENV" > "$RUNNER_TEMP/env.sh"; . "$RUNNER_TEMP/env.sh"; : > "$GITHUB_ENV"`,
        `while IFS= read -r p; do [ -n "$p" ] && PATH="$p:$PATH"; done < "$GITHUB_PATH"; : > "$GITHUB_PATH"`,
        `if [ $code = 0 ]; then ${mark("step", j, n, "end", "success")}; else echo "##[error]Process completed with exit code $code."; ${
          step.continueOnError ? "" : "FAILED=1; "
        }${mark("step", j, n, "end", "failure")}; fi`,
        `else ${mark("step", j, n, "end", "skipped")}; fi`,
      );
    });
    lines.push(
      mark("step", j, last, "start"),
      mark("step", j, last, "end", "success"),
      "exit $FAILED",
      ")",
      `if [ $? = 0 ]; then c=success; else c=failure; fi`,
      "else",
      ...job.steps.map((_, k) => mark("step", j, k + 1, "end", "skipped")),
      "c=skipped",
      "fi",
      mark("job", j, "end", "$c"),
      // a matrix job counts as failed when any of its variants fails
      `[ "\${R[${q(job.key)}]}" = failure ] || R[${q(job.key)}]=$c`,
    );
  });
  lines.push(mark("run", "end"));

  out[`${WR}/main.sh`] = lines.filter((l) => l !== "").join("\n");
  return out;
}
