"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// played: shown in a YAML-only simulation, where nothing ran and there is no result
export type StepState =
  | "done"
  | "current"
  | "pending"
  | "failed"
  | "skipped"
  | "played"
  // could not run: the step needs repo secrets
  | "blocked";

export type LoaderStep = {
  text: string;
  // omit to derive from position: before current = done, current, after = pending
  state?: StepState;
  detail?: string;
};

const ROW = 40;

function OutlineCheck({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      className={cn("size-6", className)}
    >
      <title>pending</title>
      <circle cx="12" cy="12" r="9" />
      <path
        d="M8.5 12.5l2.5 2.5 4.5-5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FilledCheck({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={cn("size-6", className)}
    >
      <title>done</title>
      <path
        fillRule="evenodd"
        d="M2.25 12c0-5.385 4.365-9.75 9.75-9.75s9.75 4.365 9.75 9.75-4.365 9.75-9.75 9.75S2.25 17.385 2.25 12zm13.36-1.814a.75.75 0 10-1.22-.872l-3.236 4.53L9.53 12.22a.75.75 0 00-1.06 1.06l2.25 2.25a.75.75 0 001.14-.094l3.75-5.25z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function FilledCross({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={cn("size-6", className)}
    >
      <title>failed</title>
      <path
        fillRule="evenodd"
        d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25zm-1.72 6.97a.75.75 0 10-1.06 1.06L10.94 12l-1.72 1.72a.75.75 0 101.06 1.06L12 13.06l1.72 1.72a.75.75 0 101.06-1.06L13.06 12l1.72-1.72a.75.75 0 10-1.06-1.06L12 10.94l-1.72-1.72z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function SkipIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      className={cn("size-6", className)}
    >
      <title>skipped</title>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" strokeLinecap="round" />
    </svg>
  );
}

export function StepIcon({ state }: { state: StepState }) {
  if (state === "current") {
    return (
      <span className="relative flex">
        <FilledCheck className="text-lime-400" />
        <span className="absolute inset-0 animate-ping rounded-full bg-lime-400/30" />
      </span>
    );
  }
  if (state === "done") return <FilledCheck className="text-zinc-200" />;
  if (state === "failed") return <FilledCross className="text-red-400" />;
  if (state === "skipped") return <SkipIcon className="text-zinc-500" />;
  if (state === "played") return <OutlineCheck className="text-sky-400/80" />;
  if (state === "blocked") return <FilledCross className="text-amber-400" />;
  return <OutlineCheck className="text-zinc-300" />;
}

// timer mode: advances one step per `interval` and stops on the last (for requests with no progress events)
function useTimedStep(
  open: boolean,
  count: number,
  interval: number,
  controlled: boolean,
): number {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (controlled) return;
    if (!open) {
      setStep(0);
      return;
    }
    const timer = setInterval(
      () => setStep((s) => Math.min(s + 1, count - 1)),
      interval,
    );
    return () => clearInterval(timer);
  }, [open, count, interval, controlled]);
  return step;
}

export function StepsLoader({
  open,
  steps,
  current,
  interval = 1_200,
  title,
  children,
}: {
  open: boolean;
  steps: LoaderStep[];
  // controlled: which step is in progress; omit to advance on a timer
  current?: number;
  interval?: number;
  title?: string;
  children?: React.ReactNode;
}) {
  const timed = useTimedStep(
    open,
    steps.length,
    interval,
    current !== undefined,
  );
  const value = current ?? timed;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="dark fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-zinc-950/90 text-zinc-100 backdrop-blur-xl"
        >
          {/* soft teal glow under the list, as in the reference */}
          <motion.div
            aria-hidden
            className="pointer-events-none absolute top-[62%] left-1/2 size-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-500/25 blur-[90px]"
            animate={{ scale: [1, 1.12, 1], opacity: [0.7, 1, 0.7] }}
            transition={{
              duration: 6,
              repeat: Number.POSITIVE_INFINITY,
              ease: "easeInOut",
            }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -top-40 right-0 size-[520px] rounded-full bg-white/5 blur-[110px]"
          />

          {title && (
            <p className="relative mb-8 text-xs font-medium tracking-widest text-zinc-500 uppercase">
              {title}
            </p>
          )}

          <div className="relative h-[280px] w-full max-w-md overflow-hidden px-6 [mask-image:linear-gradient(to_bottom,transparent,black_18%,black_82%,transparent)]">
            <div className="pt-[120px]">
              {steps.map((step, index) => {
                const state: StepState =
                  step.state ??
                  (index < value
                    ? "done"
                    : index === value
                      ? "current"
                      : "pending");
                const distance = Math.abs(index - value);
                return (
                  <motion.div
                    key={`${index}-${step.text}`}
                    className="flex h-10 items-center gap-3"
                    initial={{ opacity: 0, y: -(value * ROW) }}
                    animate={{
                      opacity: Math.max(1 - distance * 0.2, 0.15),
                      y: -(value * ROW),
                    }}
                    transition={{ duration: 0.5, ease: "easeOut" }}
                  >
                    <StepIcon state={state} />
                    <div className="min-w-0">
                      <p
                        className={cn(
                          "truncate text-[15px]",
                          state === "current" && "text-lime-400",
                          state === "done" && "text-zinc-200",
                          state === "pending" && "text-zinc-300",
                          state === "failed" && "text-red-400",
                          state === "skipped" &&
                            "text-zinc-500 line-through decoration-zinc-600",
                        )}
                      >
                        {step.text}
                      </p>
                    </div>
                    {step.detail && (
                      <span className="ml-auto shrink-0 text-xs text-zinc-500">
                        {step.detail}
                      </span>
                    )}
                  </motion.div>
                );
              })}
            </div>
          </div>

          {children && (
            <div className="relative mt-8 flex gap-2">{children}</div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// GitHub step status → loader state
export function stepStateOf(
  status: string,
  conclusion: string | null,
): StepState {
  if (status === "in_progress") return "current";
  if (status !== "completed") return "pending";
  if (conclusion === "simulated") return "played";
  if (conclusion === "no_credentials") return "blocked";
  if (conclusion === "success") return "done";
  if (
    conclusion === "skipped" ||
    conclusion === "neutral" ||
    conclusion === "cancelled"
  )
    return "skipped";
  return "failed";
}

// the loader's look, inline: a dark panel with the glow, the current step in lime, others fading by distance
export function StepsList({
  steps,
  className,
  onSelect,
}: {
  steps: LoaderStep[];
  className?: string;
  // makes finished steps clickable, e.g. to open their log
  onSelect?: (index: number) => void;
}) {
  const states = steps.map((s) => s.state ?? "pending");
  const running = states.indexOf("current");
  const failed = states.findIndex((s) => s === "failed" || s === "blocked");
  // focus: the running step, else the first failure, else the last finished one
  const focus =
    running >= 0
      ? running
      : failed >= 0
        ? failed
        : Math.max(
            0,
            states.lastIndexOf("done"),
            states.lastIndexOf("skipped"),
            states.lastIndexOf("played"),
          );
  const finished = states.every(
    (s) => s === "done" || s === "skipped" || s === "played",
  );
  const list = useRef<HTMLOListElement>(null);
  // the panel has a fixed height; it scrolls itself so the step in focus stays in the middle
  useEffect(() => {
    const ol = list.current;
    const li = ol?.children[focus] as HTMLElement | undefined;
    if (!ol || !li) return;
    ol.scrollTo({
      top: li.offsetTop - ol.clientHeight / 2 + li.offsetHeight / 2,
      behavior: "smooth",
    });
  }, [focus]);

  return (
    <div
      className={cn(
        "dark relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 px-5 py-2 text-zinc-100",
        className,
      )}
    >
      <motion.div
        aria-hidden
        className="pointer-events-none absolute left-1/3 size-72 -translate-x-1/2 rounded-full bg-cyan-500/20 blur-[80px]"
        animate={{
          top: `${Math.min(50, ((focus + 0.5) / Math.max(1, steps.length)) * 100)}%`,
          opacity: running >= 0 ? [0.6, 1, 0.6] : 0.5,
        }}
        style={{ translateY: "-50%" }}
        transition={{
          top: { type: "spring", stiffness: 80, damping: 18 },
          opacity: { duration: 3, repeat: Number.POSITIVE_INFINITY },
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-16 size-64 rounded-full bg-white/5 blur-[90px]"
      />
      <ol
        ref={list}
        className="relative max-h-[420px] overflow-y-auto py-2 [scrollbar-width:thin] [mask-image:linear-gradient(to_bottom,transparent,black_6%,black_94%,transparent)]"
      >
        {steps.map((step, index) => {
          const state = states[index];
          const distance = Math.abs(index - focus);
          return (
            <motion.li
              key={`${index}-${step.text}`}
              layout
              initial={{ opacity: 0, x: -6 }}
              animate={{
                opacity: finished ? 1 : Math.max(1 - distance * 0.15, 0.35),
                x: 0,
              }}
              transition={{ duration: 0.35, delay: index * 0.03 }}
              className="flex h-10 items-center"
            >
              <button
                type="button"
                disabled={!onSelect || state === "pending"}
                onClick={() => onSelect?.(index)}
                className={cn(
                  "-mx-2 flex h-9 w-[calc(100%+1rem)] min-w-0 items-center gap-3 rounded-md px-2 text-left",
                  onSelect &&
                    state !== "pending" &&
                    "cursor-pointer hover:bg-white/5",
                  state === "failed" && onSelect && "hover:bg-red-500/10",
                )}
              >
                <StepIcon state={state} />
                <span
                  className={cn(
                    "truncate text-sm",
                    state === "current" && "text-lime-400",
                    state === "done" && "text-zinc-200",
                    state === "pending" && "text-zinc-400",
                    state === "failed" && "text-red-400",
                    state === "skipped" &&
                      "text-zinc-500 line-through decoration-zinc-600",
                    state === "played" && "text-sky-300/90",
                    state === "blocked" && "text-amber-300",
                  )}
                >
                  {step.text}
                </span>
                {step.detail && (
                  <span className="ml-auto shrink-0 text-xs text-zinc-500">
                    {step.detail}
                  </span>
                )}
                {onSelect && state === "failed" && (
                  <span className="ml-auto shrink-0 text-[11px] text-red-300/80">
                    Why it failed →
                  </span>
                )}
              </button>
            </motion.li>
          );
        })}
        {steps.length === 0 && (
          <li className="py-2 text-sm text-zinc-500">No steps yet.</li>
        )}
      </ol>
    </div>
  );
}
