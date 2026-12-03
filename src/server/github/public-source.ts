import axios from "axios";
import { Errors } from "@/server/core/errors";

// Token-free reads for public repositories, none of which count against the REST API's 60/hour limit:
// git smart-HTTP (refs), jsDelivr (file listing) and raw.githubusercontent.com (file contents).

const pkt = (line: string) =>
  (line.length + 4).toString(16).padStart(4, "0") + line;

// git protocol v2 `ls-refs`, asking only for HEAD and the requested branch/tag
export async function resolveRef(
  repo: string,
  ref?: string,
): Promise<{ ref: string; sha: string }> {
  if (ref && /^[0-9a-f]{40}$/.test(ref)) return { ref, sha: ref };
  const body =
    pkt("command=ls-refs\n") +
    "0001" +
    pkt("symrefs\n") +
    pkt("peel\n") +
    pkt("ref-prefix HEAD\n") +
    (ref
      ? pkt(`ref-prefix refs/heads/${ref}\n`) +
        pkt(`ref-prefix refs/tags/${ref}\n`)
      : "") +
    "0000";
  const res = await axios
    .post<string>(`https://github.com/${repo}.git/git-upload-pack`, body, {
      headers: {
        "Git-Protocol": "version=2",
        "Content-Type": "application/x-git-upload-pack-request",
        Accept: "application/x-git-upload-pack-result",
      },
      responseType: "text",
      timeout: 15_000,
      validateStatus: () => true,
    })
    .catch((error: Error) => {
      throw Errors.upstream(`Could not reach GitHub: ${error.message}`);
    });
  if (res.status === 401 || res.status === 404) {
    throw Errors.notFound(
      `${repo} was not found. If it is private, add a GitHub token in Settings.`,
    );
  }
  if (res.status >= 400)
    throw Errors.upstream(`GitHub git endpoint answered ${res.status}`);

  const refs = new Map<string, string>();
  let head: string | undefined;
  for (const line of res.data.split("\n")) {
    const match = /^[0-9a-f]{4}([0-9a-f]{40}) (\S+)(.*)$/.exec(line);
    if (!match) continue;
    const [, sha, name, rest] = match;
    // annotated tags list the commit they point to as peeled:<sha>
    const peeled = /peeled:([0-9a-f]{40})/.exec(rest)?.[1];
    refs.set(name, peeled ?? sha);
    if (name === "HEAD")
      head = /symref-target:refs\/heads\/(\S+)/.exec(rest)?.[1];
  }
  if (!ref) {
    const sha = refs.get("HEAD");
    if (!sha || !head) throw Errors.notFound(`${repo} has no default branch`);
    return { ref: head, sha };
  }
  const sha = refs.get(`refs/heads/${ref}`) ?? refs.get(`refs/tags/${ref}`);
  if (!sha)
    throw Errors.notFound(`Branch or tag "${ref}" not found in ${repo}`);
  return { ref, sha };
}

// jsDelivr mirrors public GitHub repos; returns null when it can't (e.g. repos over its size limit)
export async function listWorkflowFiles(
  repo: string,
  sha: string,
): Promise<string[] | null> {
  // any failure (timeout, 403 for oversized repos) just means "list some other way"
  const res = await axios
    .get<{ files?: { name: string }[] }>(
      `https://data.jsdelivr.com/v1/packages/gh/${repo}@${sha}?structure=flat`,
      { timeout: 15_000 },
    )
    .catch(() => null);
  const data = res?.data;
  if (!data?.files) return null;
  return data.files
    .map((f) => f.name)
    .filter((name) => name.startsWith("/.github/workflows/"))
    .map((name) => name.slice("/.github/workflows/".length))
    .filter((name) => !name.includes("/"));
}
