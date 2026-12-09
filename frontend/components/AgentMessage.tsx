import type { AgentMsg } from "@/lib/types";

const LABELS: Record<string, string> = {
  marketing: "Marketing",
  sales: "Sales",
  product: "Product",
  teamlead: "Team Lead",
  engineer: "Engineer",
};

export const roleLabel = (a: string) => LABELS[a] ?? a;

export function AgentMessage({ msg }: { msg: AgentMsg }) {
  const down = msg.availability === "unavailable";
  return (
    <article className="rounded-lg border border-line bg-surface p-4" aria-label={`${roleLabel(msg.agent)} position`}>
      <header className="mb-2 flex items-center gap-2 text-sm">
        <span className="rounded bg-accent/10 px-2 py-0.5 font-medium text-accent">{roleLabel(msg.agent)}</span>
        {msg.stance && <span className="text-muted">{msg.stance}</span>}
        {msg.grounded && <span className="text-muted" title="Used web research">· researched</span>}
      </header>
      {down ? (
        <p className="text-sm italic text-warn">Unavailable this round. The debate continued without this expert.</p>
      ) : (
        <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{msg.content}</p>
      )}
    </article>
  );
}
