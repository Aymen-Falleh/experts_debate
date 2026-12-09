import type { Status } from "@/lib/types";

const STYLES: Record<Status, string> = {
  queued: "text-muted border-line",
  running: "text-accent border-accent",
  completed: "text-ok border-ok",
  failed: "text-bad border-bad",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs ${STYLES[status]}`}>
      {status === "running" ? "running…" : status}
    </span>
  );
}
