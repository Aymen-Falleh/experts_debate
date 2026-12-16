"use client";

import { useEffect, useState } from "react";
import { getDebate, streamUrl } from "@/lib/api";
import { rememberId } from "@/lib/history";
import type { DebateView, StreamEvent } from "@/lib/types";
import { applyEvent, emptyView, fromApi } from "@/lib/view";
import { DebateThread } from "./DebateThread";

const RETRY_MS = 2000;

/** Loads the persisted debate; if it is still in flight, follows the SSE stream live and
 *  reconnects if the stream drops (e.g. the server restarts and resumes the debate). */
export function DebateLive({ id }: { id: string }) {
  const [view, setView] = useState<DebateView>(emptyView(id));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let loaded = false;

    async function sync() {
      try {
        const d = await getDebate(id);
        if (cancelled) return;
        const finished = d.status === "completed" || d.status === "failed";
        // Rounds are only persisted at the end, so never overwrite live ones with an unfinished state.
        if (!loaded || finished) setView(fromApi(d));
        if (!loaded) rememberId(id);
        loaded = true;
        if (!finished) follow();
      } catch (e) {
        if (cancelled) return;
        if (loaded) reconnect(); // the server may just be restarting
        else setError(e instanceof Error ? e.message : "Could not load debate");
      }
    }

    function reconnect() {
      es?.close();
      clearTimeout(retry);
      retry = setTimeout(sync, RETRY_MS);
    }

    function follow() {
      es = new EventSource(streamUrl(id));
      const handle = (raw: MessageEvent) => {
        const ev = JSON.parse(raw.data) as StreamEvent;
        setView((v) => applyEvent(v, ev));
        if (ev.type === "done") {
          es?.close();
          void sync(); // canonical state
        }
      };
      for (const t of ["status", "node", "done"]) es.addEventListener(t, handle as EventListener);
      es.onerror = reconnect;
    }

    void sync();

    return () => {
      cancelled = true;
      clearTimeout(retry);
      es?.close();
    };
  }, [id]);

  if (error) return <p className="p-6 text-bad" role="alert">{error}</p>;
  return <DebateThread view={view} />;
}
