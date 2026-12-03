import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// placeholders shaped like the content they stand in for

export function WorkspaceSkeleton() {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <aside className="flex w-full shrink-0 flex-col gap-2 border-b p-3 md:w-64 md:border-r md:border-b-0">
        <Skeleton className="mb-2 h-3 w-24" />
        {["a", "b", "c", "d", "e"].map((k) => (
          <div key={k} className="flex items-center gap-2 px-2 py-1.5">
            <Skeleton className="size-4 rounded-full" />
            <Skeleton className="h-4 flex-1" />
          </div>
        ))}
      </aside>
      <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 md:p-6">
        <Skeleton className="h-4 w-72" />
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-40" />
          </div>
          <Skeleton className="h-9 w-32" />
        </div>
        <Skeleton className="h-80 w-full rounded-xl" />
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
      </main>
    </div>
  );
}

// the dark steps panel, still loading
export function StepsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-zinc-950 px-5 py-5">
      {Array.from({ length: rows }, (_, i) => (
        <div key={`row-${i.toString()}`} className="flex items-center gap-3">
          <Skeleton className="size-6 shrink-0 rounded-full bg-zinc-800" />
          <Skeleton
            className={cn(
              "h-4 bg-zinc-800",
              ["w-2/5", "w-3/5", "w-1/2", "w-2/3", "w-1/3"][i % 5],
            )}
          />
        </div>
      ))}
    </div>
  );
}

// log lines, still loading
export function LogSkeleton({ lines = 8 }: { lines?: number }) {
  return (
    <div className="flex flex-col gap-2 p-3">
      {Array.from({ length: lines }, (_, i) => (
        <div key={`line-${i.toString()}`} className="flex items-center gap-3">
          <Skeleton className="h-3 w-6 shrink-0 bg-zinc-800" />
          <Skeleton
            className={cn(
              "h-3 bg-zinc-800",
              ["w-3/4", "w-1/2", "w-5/6", "w-2/5", "w-2/3", "w-1/3"][i % 6],
            )}
          />
        </div>
      ))}
    </div>
  );
}
