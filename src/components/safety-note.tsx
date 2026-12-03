import {
  DatabaseLockedIcon,
  ShieldKeyIcon,
  ViewOffSlashIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { GlowingEffect } from "@/components/ui/glowing-effect";
import { cn } from "@/lib/utils";

const POINTS = [
  {
    icon: DatabaseLockedIcon,
    title: "Nothing is stored",
    text: "There is no database. Your token lives only in this browser tab and is gone when you close it.",
  },
  {
    icon: ShieldKeyIcon,
    title: "Encrypted before sending",
    text: "Secrets are sealed with GitHub's public key and kept as temporary environment secrets only while the run lasts.",
  },
  {
    icon: ViewOffSlashIcon,
    title: "Deleted afterwards",
    text: "Temporary values are removed when the run finishes. Existing GitHub values are never overwritten.",
  },
];

export function SafetyNote({
  compact,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  if (compact) {
    return (
      <div
        className={cn(
          "flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs text-emerald-900 dark:text-emerald-200",
          className,
        )}
      >
        <HugeiconsIcon
          icon={ShieldKeyIcon}
          size={16}
          className="mt-0.5 shrink-0"
        />
        <p>
          <span className="font-medium">Your keys are not stored.</span> Secrets
          are encrypted, used only for this run, then deleted from GitHub. There
          is no database.
        </p>
      </div>
    );
  }
  return (
    <div className={cn("grid gap-3 sm:grid-cols-3", className)}>
      {POINTS.map((point) => (
        <div
          key={point.title}
          className="relative rounded-xl border bg-card p-4"
        >
          <GlowingEffect
            spread={40}
            glow
            proximity={64}
            inactiveZone={0.01}
            borderWidth={2}
            disabled={false}
          />
          <div className="mb-2 flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <HugeiconsIcon icon={point.icon} size={16} />
          </div>
          <p className="text-sm font-medium">{point.title}</p>
          <p className="mt-1 text-xs text-muted-foreground">{point.text}</p>
        </div>
      ))}
    </div>
  );
}
