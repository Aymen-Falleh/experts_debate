"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { listDebates } from "@/lib/api";
import { loadIds } from "@/lib/history";
import type { ApiDebate } from "@/lib/types";
import { StatusBadge } from "./StatusBadge";

export function Sidebar() {
  const pathname = usePathname();
  const [items, setItems] = useState<ApiDebate[]>([]);
  const [open, setOpen] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setItems(await listDebates(loadIds()));
    } catch {
      /* sidebar is best-effort; the main panel reports real errors */
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0); // async, so the effect itself never sets state
    window.addEventListener("debates-changed", refresh);
    const t = setInterval(refresh, 8000); // keeps running/queued badges fresh
    return () => {
      window.removeEventListener("debates-changed", refresh);
      clearInterval(t);
      clearTimeout(first);
    };
  }, [refresh]);

  return (
    <aside className={`border-r border-line bg-surface ${open ? "w-72" : "w-12"} shrink-0 transition-[width]`}>
      <div className="flex items-center justify-between p-3">
        {open && <span className="font-semibold">Experts Debate</span>}
        <button onClick={() => setOpen(!open)} aria-label={open ? "Collapse sidebar" : "Expand sidebar"} className="rounded p-1 text-muted hover:bg-bg">
          {open ? "‹" : "›"}
        </button>
      </div>
      {open && (
        <nav className="flex flex-col gap-1 px-2 pb-4" aria-label="Debate history">
          <Link href="/new" className="mb-2 rounded-lg bg-accent px-3 py-2 text-center text-sm font-medium text-accent-ink">
            New debate
          </Link>
          {items.length === 0 && <p className="px-2 text-sm text-muted">Your debates will appear here.</p>}
          {items.map((d) => (
            <Link
              key={d.id}
              href={`/debate/${d.id}`}
              aria-current={pathname === `/debate/${d.id}` ? "page" : undefined}
              className="flex flex-col gap-1 rounded-lg px-2 py-2 text-sm hover:bg-bg aria-[current=page]:bg-bg"
            >
              <span className="line-clamp-2">{d.idea_text.split("\n")[0]}</span>
              <span><StatusBadge status={d.status} /></span>
            </Link>
          ))}
        </nav>
      )}
    </aside>
  );
}
