"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { listDebates } from "@/lib/api";
import { dayGroup, forgetId, loadIds } from "@/lib/history";
import type { ApiDebate } from "@/lib/types";
import { UiIcon } from "./icons";
import { ThemeToggle } from "./ThemeToggle";

const unfinished = (d: ApiDebate) => d.status === "queued" || d.status === "running";
const STATUS_WORD = { queued: "Waiting", running: "In progress", paused: "Paused", failed: "Failed", completed: "" } as const;

export type Load = "loading" | "ready" | "failed";
const EMPTY: Record<Load, string> = {
  loading: "Loading your debates…",
  ready: "Your debates will be listed here.",
  failed: "Your debates could not be loaded. They will come back when the server does.",
};

export function History({ items, load, onPick }: { items: ApiDebate[]; load: Load; onPick?: () => void }) {
  const nav = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const groups = new Map<string, ApiDebate[]>();
  for (const d of items) {
    const g = dayGroup(d.created_at);
    groups.set(g, [...(groups.get(g) ?? []), d]);
  }
  function remove(id: string) {
    // The pressed button disappears, so move focus to the neighbouring debate, or to "New debate".
    const links = [...(nav.current?.querySelectorAll<HTMLAnchorElement>("a") ?? [])];
    const at = links.findIndex((a) => a.getAttribute("href") === `/debate/${id}`);
    (links[at + 1] ?? links[at - 1])?.focus();
    forgetId(id);
  }
  return (
    <nav ref={nav} aria-label="Debate history" className="history">
      <Link href="/new" onClick={onPick} className="btn"><UiIcon name="plus" className="size-4" />New debate</Link>
      {items.length === 0 && <p>{EMPTY[load]}</p>}
      {[...groups].map(([name, list]) => (
        <section key={name} aria-label={name}>
          <h2>{name}</h2>
          <ul>
            {list.map((d) => (
              <li key={d.id}>
                <Link href={`/debate/${d.id}`} onClick={onPick} aria-current={pathname === `/debate/${d.id}` ? "page" : undefined}>
                  <span className="line-clamp-2">{d.idea_text.split("\n")[0]}</span>
                  {STATUS_WORD[d.status] && <small data-status={d.status}>{STATUS_WORD[d.status]}</small>}
                </Link>
                <button type="button" className="cover-icon" onClick={() => remove(d.id)}
                  aria-label={`Remove from history: ${d.idea_text.slice(0, 60)}`}>
                  <UiIcon name="close" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

/** The debates this browser remembers, refreshed while any of them is still running. */
export function useHistory() {
  const [items, setItems] = useState<ApiDebate[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const busy = items.some(unfinished);

  const refresh = useCallback(async () => {
    try {
      setItems(await listDebates(loadIds()));
      setLoad("ready");
    } catch {
      setLoad("failed");
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(refresh, 0); // async, so the effect itself never sets state
    window.addEventListener("debates-changed", refresh);
    return () => {
      window.removeEventListener("debates-changed", refresh);
      clearTimeout(first);
    };
  }, [refresh]);

  useEffect(() => {
    if (!busy && load !== "failed") return; // otherwise nothing can change by itself
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [busy, load, refresh]);

  return { items, load };
}

export function Sidebar() {
  const { items, load } = useHistory();
  const [open, setOpen] = useState(true);
  const drawer = useRef<HTMLDialogElement>(null);

  const close = () => drawer.current?.close();
  return (
    <>
      <aside className="cover" data-open={open}>
        <div className="cover-bar">
          {open && <Link href="/new" className="wordmark">Experts Debate</Link>}
          {open && <ThemeToggle />}
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="cover-icon"
            aria-label={open ? "Collapse history" : "Expand history"}>
            <UiIcon name={open ? "collapse" : "expand"} />
          </button>
        </div>
        {open && <History items={items} load={load} />}
      </aside>

      <div className="cover-mobile">
        <button type="button" className="cover-icon" aria-label="Open history" onClick={() => drawer.current?.showModal()}>
          <UiIcon name="menu" />
        </button>
        <Link href="/new" className="wordmark">Experts Debate</Link>
        <ThemeToggle />
      </div>
      <dialog ref={drawer} className="drawer" aria-label="History" onClick={(e) => e.target === drawer.current && close()}>
        <div>
          <div className="cover-bar">
            <span className="wordmark">Experts Debate</span>
            <button type="button" className="cover-icon" aria-label="Close history" onClick={close}><UiIcon name="close" /></button>
          </div>
          <History items={items} load={load} onPick={close} />
        </div>
      </dialog>
    </>
  );
}
