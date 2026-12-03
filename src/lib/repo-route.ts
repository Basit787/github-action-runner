"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useRunnerStore } from "@/stores/runner-store";

// "https://github.com/o/r.git" or "o/r" → "o/r"
const clean = (name: string) =>
  name
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");

// the repo page lives at /owner/repo, or /owner/repo/tree/branch, like on GitHub
export function repoPath(name: string, ref?: string): string {
  const [owner, repo] = clean(name).split("/");
  const base = `/${encodeURIComponent(owner ?? "")}/${encodeURIComponent(repo ?? "")}`;
  return ref
    ? `${base}/tree/${ref.split("/").map(encodeURIComponent).join("/")}`
    : base;
}

export function parseRepoPath(
  pathname: string,
): { name: string; ref?: string } | null {
  const [owner, repo, tree, ...ref] = pathname
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
  if (!owner || !repo) return null;
  return {
    name: `${owner}/${repo}`,
    ref: tree === "tree" && ref.length ? ref.join("/") : undefined,
  };
}

// opening or leaving a repo is a page change, so the browser's back button returns home
export function useRepoNavigation() {
  const router = useRouter();
  return {
    open: (name: string, ref?: string) => router.push(repoPath(name, ref)),
    close: () => router.push("/"),
  };
}

// keeps the store's open repo in step with the URL (back/forward, reloads, shared links)
export function useRepoRouteSync(): boolean {
  const pathname = usePathname();
  const route = parseRepoPath(pathname);
  const name = route?.name;
  const ref = route?.ref;
  useEffect(() => {
    const { repo, openRepo, closeRepo } = useRunnerStore.getState();
    if (!name) {
      if (repo) closeRepo();
    } else if (repo?.name !== name || repo?.ref !== ref) {
      openRepo(name, ref);
    }
  }, [name, ref]);
  return Boolean(name);
}
