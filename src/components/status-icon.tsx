import {
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Loading03Icon,
  MinusSignCircleIcon,
  PlayCircleIcon,
  SquareLock02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { cn } from "@/lib/utils";

export type RunState =
  | "success"
  | "failure"
  | "running"
  | "queued"
  | "skipped"
  // played back from the YAML without running: says nothing about pass or fail
  | "simulated"
  // needs repo secrets, which can't be read without access to the repo's settings
  | "no_credentials"
  | "idle";

export function toRunState(
  status?: string,
  conclusion?: string | null,
): RunState {
  if (!status) return "idle";
  if (status !== "completed")
    return status === "in_progress" ? "running" : "queued";
  if (conclusion === "success") return "success";
  if (conclusion === "simulated") return "simulated";
  if (conclusion === "no_credentials") return "no_credentials";
  if (conclusion === "skipped" || conclusion === "neutral") return "skipped";
  return "failure";
}

const ICONS = {
  success: {
    icon: CheckmarkCircle02Icon,
    className: "text-emerald-600 dark:text-emerald-400",
  },
  failure: {
    icon: CancelCircleIcon,
    className: "text-red-600 dark:text-red-400",
  },
  running: { icon: Loading03Icon, className: "animate-spin text-amber-500" },
  queued: { icon: Clock01Icon, className: "text-muted-foreground" },
  skipped: { icon: MinusSignCircleIcon, className: "text-muted-foreground" },
  simulated: { icon: PlayCircleIcon, className: "text-sky-500" },
  no_credentials: { icon: SquareLock02Icon, className: "text-amber-500" },
  idle: { icon: Clock01Icon, className: "text-muted-foreground/60" },
} as const;

export const STATE_LABEL: Record<RunState, string> = {
  success: "Success",
  failure: "Failed",
  running: "In progress",
  queued: "Queued",
  skipped: "Skipped",
  simulated: "Simulated (not executed)",
  no_credentials: "No credentials found to run",
  idle: "Not run",
};

export function StatusIcon({
  state,
  size = 16,
  className,
}: {
  state: RunState;
  size?: number;
  className?: string;
}) {
  const { icon, className: tone } = ICONS[state];
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      className={cn("shrink-0", tone, className)}
    />
  );
}
