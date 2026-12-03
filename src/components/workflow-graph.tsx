"use client";

import "@xyflow/react/dist/style.css";
import { Rocket01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  useNodesInitialized,
  useReactFlow,
} from "@xyflow/react";
import { useTheme } from "next-themes";
import { useEffect, useMemo } from "react";
import {
  type RunState,
  StatusIcon,
  toRunState,
} from "@/components/status-icon";
import type { RunJob, Workflow } from "@/lib/types";
import { cn } from "@/lib/utils";

const ENV_TONES = [
  "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  "bg-teal-500/10 text-teal-700 dark:text-teal-300",
];

const BORDER: Record<RunState, string> = {
  success: "border-emerald-500/60",
  failure: "border-red-500/70",
  running: "border-amber-500/70 shadow-amber-500/20 shadow-md",
  queued: "border-border",
  skipped: "border-border opacity-60",
  idle: "border-border",
  simulated: "border-sky-500/60 border-dashed",
  no_credentials: "border-amber-500/70 border-dashed",
};

type JobData = {
  label: string;
  environment: string | null;
  envTone: string;
  steps: number;
  state: RunState;
  selected: boolean;
  trigger?: boolean;
};

function JobNode({ data }: NodeProps<Node<JobData>>) {
  if (data.trigger) {
    return (
      <div className="flex items-center gap-2 rounded-full border border-dashed bg-muted/60 px-3 py-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon icon={Rocket01Icon} size={14} />
        <span className="max-w-40 truncate">{data.label}</span>
        <Handle
          type="source"
          position={Position.Right}
          className="!bg-muted-foreground/50"
        />
      </div>
    );
  }
  return (
    <div
      className={cn(
        "w-52 cursor-pointer rounded-lg border bg-card px-3 py-2.5 text-card-foreground shadow-sm transition-shadow hover:shadow-md",
        BORDER[data.state],
        data.selected && "ring-2 ring-primary/40",
      )}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!bg-muted-foreground/50"
      />
      <div className="flex items-center gap-2">
        <StatusIcon state={data.state} size={15} />
        <span className="truncate text-xs font-medium">{data.label}</span>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 pl-[23px] text-[10px] text-muted-foreground">
        {data.environment && (
          <span
            className={cn("rounded px-1.5 py-0.5 font-medium", data.envTone)}
          >
            {data.environment}
          </span>
        )}
        <span>{data.steps} steps</span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!bg-muted-foreground/50"
      />
    </div>
  );
}

const nodeTypes = { job: JobNode };

// a matrix job shows up in the API as "name (a, b)", so several API jobs can belong to one node
export function jobState(
  name: string,
  id: string,
  runJobs?: RunJob[],
): RunState {
  if (!runJobs) return "idle";
  const matches = runJobs.filter(
    (j) => j.name === name || j.name === id || j.name.startsWith(`${name} (`),
  );
  if (matches.length === 0) return "queued";
  const states = matches.map((j) => toRunState(j.status, j.conclusion));
  if (states.includes("failure")) return "failure";
  if (states.includes("no_credentials")) return "no_credentials";
  if (states.includes("running")) return "running";
  if (states.includes("queued")) return "queued";
  if (states.includes("simulated")) return "simulated";
  return states.every((s) => s === "skipped") ? "skipped" : "success";
}

export function envTone(
  workflow: Workflow,
  environment: string | null,
): string {
  const envs = [
    ...new Set(
      workflow.jobs.flatMap((j) => (j.environment ? [j.environment] : [])),
    ),
  ];
  return environment
    ? ENV_TONES[envs.indexOf(environment) % ENV_TONES.length]
    : "";
}

// pans the graph so the given node sits in the middle, e.g. the workflow running now
function FocusNode({ id }: { id: string }) {
  const flow = useReactFlow();
  const ready = useNodesInitialized();
  useEffect(() => {
    if (!ready) return;
    const node = flow.getNode(id);
    if (!node) return;
    const width = node.measured?.width ?? 200;
    const height = node.measured?.height ?? 60;
    // next frame: the viewport needs its size before it can centre anything
    const frame = requestAnimationFrame(() =>
      flow.setCenter(
        node.position.x + width / 2,
        node.position.y + height / 2,
        {
          zoom: 1.8,
          duration: 800,
        },
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, [flow, ready, id]);
  return null;
}

export function WorkflowGraph({
  workflow,
  runJobs,
  selectedJob,
  onSelectJob,
  focusJob,
  className,
}: {
  workflow: Workflow;
  runJobs?: RunJob[];
  selectedJob?: string | null;
  onSelectJob?: (jobId: string) => void;
  // keep this node centred; the graph scrolls to it whenever it changes
  focusJob?: string | null;
  className?: string;
}) {
  const { resolvedTheme } = useTheme();
  const { nodes, edges } = useMemo(() => {
    const byId = new Map(workflow.jobs.map((j) => [j.id, j]));
    const depth = new Map<string, number>();
    const depthOf = (id: string, seen = new Set<string>()): number => {
      const known = depth.get(id);
      if (known !== undefined) return known;
      if (seen.has(id)) return 1;
      seen.add(id);
      const needs = byId.get(id)?.needs.filter((n) => byId.has(n)) ?? [];
      const d = needs.length
        ? 1 + Math.max(...needs.map((n) => depthOf(n, seen)))
        : 1;
      depth.set(id, d);
      return d;
    };
    for (const job of workflow.jobs) depthOf(job.id);

    const columns = new Map<number, string[]>();
    for (const job of workflow.jobs) {
      const d = depth.get(job.id) ?? 1;
      columns.set(d, [...(columns.get(d) ?? []), job.id]);
    }
    const rowGap = 96;
    const tallest = Math.max(1, ...[...columns.values()].map((c) => c.length));

    const nodes: Node<JobData>[] = [
      {
        id: "__trigger",
        type: "job",
        position: { x: 0, y: ((tallest - 1) * rowGap) / 2 + 18 },
        data: {
          label: workflow.events.join(", ") || "trigger",
          environment: null,
          envTone: "",
          steps: 0,
          state: "idle",
          selected: false,
          trigger: true,
        },
        draggable: false,
        selectable: false,
      },
      ...workflow.jobs.map((job) => {
        const d = depth.get(job.id) ?? 1;
        const column = columns.get(d) ?? [];
        const offset = ((tallest - column.length) * rowGap) / 2;
        return {
          id: job.id,
          type: "job",
          position: {
            x: 40 + d * 260,
            y: offset + column.indexOf(job.id) * rowGap,
          },
          data: {
            label: job.name,
            environment: job.environment,
            envTone: envTone(workflow, job.environment),
            steps: job.steps.length,
            state: jobState(job.name, job.id, runJobs),
            selected: job.id === selectedJob,
          },
        };
      }),
    ];

    const edge = (source: string, target: string): Edge => {
      const running =
        jobState(byId.get(target)?.name ?? "", target, runJobs) === "running";
      return {
        id: `${source}->${target}`,
        source,
        target,
        type: "smoothstep",
        animated: running,
        style: { strokeWidth: 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14 },
      };
    };
    const edges: Edge[] = workflow.jobs.flatMap((job) => {
      const needs = job.needs.filter((n) => byId.has(n));
      return needs.length
        ? needs.map((n) => edge(n, job.id))
        : [edge("__trigger", job.id)];
    });
    return { nodes, edges };
  }, [workflow, runJobs, selectedJob]);

  return (
    <div
      className={cn(
        "h-80 w-full overflow-hidden rounded-xl border bg-muted/20",
        className,
      )}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        className={resolvedTheme === "dark" ? "dark" : undefined}
        // a focused graph is centred on its node instead of fitted to the whole chain
        fitView={!focusJob}
        fitViewOptions={{ padding: 0.25, maxZoom: 1.1 }}
        nodesConnectable={false}
        onNodeClick={(_, node) => {
          if (node.id !== "__trigger") onSelectJob?.(node.id);
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
        <Controls showInteractive={false} position="bottom-right" />
        {focusJob && <FocusNode id={focusJob} />}
      </ReactFlow>
    </div>
  );
}
