"use client";

import { type QueryKey, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useRunnerStore } from "@/stores/runner-store";

// useQuery backed by the sessionStorage cache in the zustand store:
// cached data shows instantly and counts as fresh for `staleTime`, then GitHub is asked again
export function useSessionQuery<T>({
  queryKey,
  queryFn,
  enabled = true,
  staleTime,
  persistIf = () => true,
  refetchInterval,
}: {
  queryKey: QueryKey;
  queryFn: () => Promise<T>;
  enabled?: boolean;
  staleTime: number | ((data: T | undefined) => number);
  // only immutable or useful data is stored, e.g. finished runs
  persistIf?: (data: T) => boolean;
  refetchInterval?: number | false | ((data: T | undefined) => number | false);
}) {
  const cacheKey = JSON.stringify(queryKey);
  const cached = useRunnerStore.getState().cache[cacheKey];
  const cacheSet = useRunnerStore((s) => s.cacheSet);
  const query = useQuery({
    queryKey,
    queryFn,
    enabled,
    retry: false,
    initialData: cached ? (cached.data as T) : undefined,
    initialDataUpdatedAt: cached?.at,
    staleTime: (q) =>
      typeof staleTime === "function"
        ? staleTime(q.state.data as T | undefined)
        : staleTime,
    refetchInterval:
      typeof refetchInterval === "function"
        ? (q) => refetchInterval(q.state.data as T | undefined)
        : refetchInterval,
  });
  const { data, dataUpdatedAt } = query;
  useEffect(() => {
    // keeps GitHub's fetch time, so cached data never looks fresher than it is
    if (data !== undefined && dataUpdatedAt && persistIf(data))
      cacheSet(cacheKey, data, dataUpdatedAt);
  }, [data, dataUpdatedAt, cacheKey, cacheSet, persistIf]);
  return query;
}
