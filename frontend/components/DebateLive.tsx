"use client";

import { useEffect, useState } from "react";
import { getDebate, streamUrl } from "@/lib/api";
import { rememberId } from "@/lib/history";
import type { DebateView, StreamEvent } from "@/lib/types";
import { applyEvent, emptyView, fromApi } from "@/lib/view";
import { DebateThread } from "./DebateThread";

/** Loads the persisted debate; if it is still in flight, follows the SSE stream live. */
export function DebateLive({ id }: { id: string }) {
  const [view, setView] = useState<DebateView>(emptyView(id));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let es: EventSource | null = null;
    let cancelled = false;

    (async () => {
      try {
        const d = await getDebate(id);
        if (cancelled) return;
        setView(fromApi(d));
        rememberId(id);
        if (d.status === "completed" || d.status === "failed") return;

        es = new EventSource(streamUrl(id));
        const handle = (raw: MessageEvent) => {
          const ev = JSON.parse(raw.data) as StreamEvent;
          setView((v) => applyEvent(v, ev));
          if (ev.type === "done") {
            es?.close();
            getDebate(id).then((full) => !cancelled && setView(fromApi(full))); // canonical state
          }
        };
        for (const t of ["status", "node", "done"]) es.addEventListener(t, handle as EventListener);
        es.onerror = () => {
          // The server closes the stream after `done`; a refetch settles any missed state.
          es?.close();
          getDebate(id).then((full) => !cancelled && setView(fromApi(full))).catch(() => {});
        };
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not load debate");
      }
    })();

    return () => {
      cancelled = true;
      es?.close();
    };
  }, [id]);

  if (error) return <p className="p-6 text-bad" role="alert">{error}</p>;
  return <DebateThread view={view} />;
}
