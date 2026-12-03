export const queryKeys = {
  repo: (repo: string, ref: string | undefined, authed: boolean) =>
    ["repo", repo, ref ?? "", authed] as const,
  run: (repo: string, runId: number) => ["run", repo, runId] as const,
  jobLog: (repo: string, runId: number, jobId: number) =>
    ["job-log", repo, runId, jobId] as const,
  annotations: (repo: string, runId: number, jobId: number) =>
    ["job-annotations", repo, runId, jobId] as const,
};
