import type { TempItem, Workflow } from "@/lib/types";
import { AppError, Errors } from "@/server/core/errors";
import { environmentName, NAME_RE } from "@/server/core/schemas";
import type { GitHubClient } from "@/server/github/github.client";
import { seal } from "@/server/github/sealed-box";

type Names = { secrets: Set<string>; vars: Set<string> };
// own: set directly on that scope; visible: what its jobs can read (env + repo + org)
export type ExistingValues = {
  own: Map<string, Names>;
  visible: Map<string, Names>;
};

export const NO_VALUES: ExistingValues = { own: new Map(), visible: new Map() };

export function scopePath(repo: string, scope: string): string {
  if (!scope) return `/repos/${repo}/actions`;
  if (!environmentName.safeParse(scope).success) {
    throw Errors.validation("Invalid environment name");
  }
  return `/repos/${repo}/environments/${encodeURIComponent(scope)}`;
}

export const environmentsOf = (workflows: Workflow[]) => [
  ...new Set(
    workflows.flatMap((w) =>
      w.environments.flatMap((g) => (g.name ? [g.name] : [])),
    ),
  ),
];

async function names(
  gh: GitHubClient,
  path: string,
  key: "secrets" | "variables",
): Promise<string[]> {
  const data = await gh.optional(
    gh.request<Record<string, { name: string }[]>>(`${path}?per_page=100`),
    { [key]: [] },
  );
  return (data[key] ?? []).map((item) => item.name);
}

export async function existingValues(
  gh: GitHubClient,
  repo: string,
  environments: string[],
): Promise<ExistingValues> {
  // without a token GitHub will not list secrets, so nothing is marked as saved
  if (!gh.authenticated) return NO_VALUES;
  const [repoSecrets, repoVars, orgSecrets, orgVars] = await Promise.all([
    names(gh, `/repos/${repo}/actions/secrets`, "secrets"),
    names(gh, `/repos/${repo}/actions/variables`, "variables"),
    names(gh, `/repos/${repo}/actions/organization-secrets`, "secrets"),
    names(gh, `/repos/${repo}/actions/organization-variables`, "variables"),
  ]);
  const base = {
    secrets: new Set([...repoSecrets, ...orgSecrets]),
    vars: new Set([...repoVars, ...orgVars]),
  };
  const own = new Map<string, Names>([
    ["", { secrets: new Set(repoSecrets), vars: new Set(repoVars) }],
  ]);
  const visible = new Map<string, Names>([["", base]]);
  await Promise.all(
    environments.map(async (env) => {
      const path = scopePath(repo, env);
      const [secrets, vars] = await Promise.all([
        names(gh, `${path}/secrets`, "secrets"),
        names(gh, `${path}/variables`, "variables"),
      ]);
      own.set(env, { secrets: new Set(secrets), vars: new Set(vars) });
      visible.set(env, {
        secrets: new Set([...base.secrets, ...secrets]),
        vars: new Set([...base.vars, ...vars]),
      });
    }),
  );
  return { own, visible };
}

export function markExisting(
  workflow: Workflow,
  found: ExistingValues,
): Workflow {
  return {
    ...workflow,
    environments: workflow.environments.map((group) => {
      const has = found.visible.get(group.name ?? "");
      return {
        ...group,
        existingSecrets: group.secrets.filter((n) => has?.secrets.has(n)),
        existingVars: group.vars.filter((n) => has?.vars.has(n)),
      };
    }),
  };
}

type Values = Record<string, Record<string, string>>;

// checks every typed value against what the workflow references and what GitHub already has
function planWrites(
  workflow: Workflow,
  found: ExistingValues,
  secrets: Values,
  vars: Values,
): { item: TempItem; value: string }[] {
  const groups = new Map(
    workflow.environments.map((g) => [g.name ?? "", g] as const),
  );
  const writes: { item: TempItem; value: string }[] = [];
  for (const [kind, values] of [
    ["secret", secrets],
    ["variable", vars],
  ] as const) {
    for (const [scope, entries] of Object.entries(values)) {
      const group = groups.get(scope);
      if (!group) throw Errors.validation(`Unknown environment: ${scope}`);
      for (const [name, value] of Object.entries(entries)) {
        if (!value) continue;
        const listed = kind === "secret" ? group.secrets : group.vars;
        if (!NAME_RE.test(name) || !listed.includes(name)) {
          throw Errors.validation(`${name} is not used by this workflow`);
        }
        const has = found.own.get(scope);
        // never overwrite a value we cannot restore afterwards
        if (kind === "secret" ? has?.secrets.has(name) : has?.vars.has(name)) {
          throw Errors.conflict(
            `${name} is already set in GitHub${scope ? ` (${scope})` : ""}. Leave it blank to use that value.`,
          );
        }
        writes.push({ item: { kind, scope, name }, value });
      }
    }
  }
  return writes;
}

// writes the typed values as temporary GitHub secrets/variables; on failure removes what it wrote
export async function writeTemporary(
  gh: GitHubClient,
  repo: string,
  workflow: Workflow,
  secrets: Values,
  vars: Values,
): Promise<TempItem[]> {
  const found = await existingValues(gh, repo, environmentsOf([workflow]));
  const writes = planWrites(workflow, found, secrets, vars);
  const created: TempItem[] = [];
  try {
    const keys = new Map<string, { key: string; key_id: string }>();
    for (const scope of new Set(writes.map((w) => w.item.scope))) {
      if (scope) {
        const exists = await gh.optional(
          gh.request(scopePath(repo, scope)).then(() => true),
          false,
        );
        if (!exists) {
          await gh.request(scopePath(repo, scope), { method: "PUT", body: {} });
          created.push({ kind: "environment", scope, name: scope });
        }
      }
      if (
        writes.some((w) => w.item.scope === scope && w.item.kind === "secret")
      ) {
        keys.set(
          scope,
          await gh.request(`${scopePath(repo, scope)}/secrets/public-key`),
        );
      }
    }
    for (const { item, value } of writes) {
      const base = scopePath(repo, item.scope);
      if (item.kind === "secret") {
        const key = keys.get(item.scope);
        if (!key) throw Errors.upstream("Missing GitHub public key");
        await gh.request(`${base}/secrets/${item.name}`, {
          method: "PUT",
          body: {
            encrypted_value: await seal(value, key.key),
            key_id: key.key_id,
          },
        });
      } else {
        await gh.request(`${base}/variables`, {
          method: "POST",
          body: { name: item.name, value },
        });
      }
      created.push(item);
    }
    return created;
  } catch (error) {
    await removeTemporary(gh, repo, created);
    throw error;
  }
}

export async function removeTemporary(
  gh: GitHubClient,
  repo: string,
  created: TempItem[],
): Promise<TempItem[]> {
  const failed: TempItem[] = [];
  // values first, then any environment this app created for them
  const ordered = [
    ...created.filter((i) => i.kind !== "environment"),
    ...created.filter((i) => i.kind === "environment"),
  ];
  for (const item of ordered) {
    if (item.kind !== "environment" && !NAME_RE.test(item.name)) continue;
    const base = scopePath(repo, item.scope);
    const path =
      item.kind === "environment"
        ? base
        : `${base}/${item.kind === "secret" ? "secrets" : "variables"}/${item.name}`;
    try {
      await gh.optional(gh.request(path, { method: "DELETE" }), undefined);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      failed.push(item);
    }
  }
  return failed;
}
