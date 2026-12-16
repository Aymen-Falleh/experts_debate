"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createDebate, getDebate, resumeDebate, streamUrl } from "@/lib/api";
import { rememberId } from "@/lib/history";
import type { DebateView, StreamEvent } from "@/lib/types";
import { applyEvent, emptyView, fromApi, isSettled } from "@/lib/view";
import { DebateThread } from "./DebateThread";

const RETRY_MS = 2000;

/** Loads the persisted debate; if it is still in flight, follows the SSE stream live and
 *  reconnects if the stream drops (e.g. the server restarts and resumes the debate). */
export function DebateLive({ id }: { id: string }) {
  const [view, setView] = useState<DebateView | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const router = useRouter();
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
        const finished = isSettled(d.status);
        // Rounds are only persisted at the end, so never overwrite live ones with an unfinished state.
        if (!loaded || finished) setView(fromApi(d));
        if (!loaded) rememberId(id);
        loaded = true;
        if (finished) setReconnecting(false);
        else follow();
      } catch (e) {
        if (cancelled) return;
        if (loaded) reconnect(); // the server may just be restarting
        else setError(e instanceof Error ? e.message : "Could not load debate");
      }
    }

    function reconnect() {
      es?.close();
      setReconnecting(true);
      clearTimeout(retry);
      retry = setTimeout(sync, RETRY_MS);
    }

    function follow() {
      es = new EventSource(streamUrl(id));
      es.onopen = () => setReconnecting(false);
      const handle = (raw: MessageEvent) => {
        const ev = JSON.parse(raw.data) as StreamEvent;
        setView((v) => applyEvent(v ?? emptyView(id), ev));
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
  }, [id, attempt]);

  const idea = view?.idea;
  useEffect(() => {
    if (idea) document.title = `${idea.length > 60 ? `${idea.slice(0, 60).trimEnd()}…` : idea} | Experts Debate`;
  }, [idea]);

  async function retry(v: DebateView) {
    setRetrying(true);
    setRetryError(null);
    try {
      if (v.status === "paused") {
        await resumeDebate(id);
        setRetrying(false);
        setAttempt((n) => n + 1); // follow the stream again
        return;
      }
      const { id: next } = await createDebate(v.idea, v.links);
      rememberId(next);
      router.push(`/debate/${next}`);
    } catch (e) {
      setRetryError(e instanceof Error ? e.message : "Could not start a new debate.");
      setRetrying(false);
    }
  }

  if (error) {
    return (
      <div className="script">
        <div className="failure">
          <p role="alert">{error}</p>
          <button type="button" className="btn" onClick={() => { setError(null); setAttempt(attempt + 1); }}>Load again</button>
        </div>
      </div>
    );
  }
  if (!view) return <p className="script aside preparing" role="status">Opening the debate</p>;
  return <DebateThread view={view} onRetry={() => retry(view)} retrying={retrying} retryError={retryError} reconnecting={reconnecting} />;
}
