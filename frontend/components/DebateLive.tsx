"use client";

import { useDebate } from "@/lib/useDebate";
import { DebateThread } from "./DebateThread";

/** The transcript: the full text of a debate, live while it runs. */
export function DebateLive({ id }: { id: string }) {
  const { view, error, reload, reconnecting, retry, retrying, retryError } = useDebate(id);
  if (error) {
    return (
      <div className="script">
        <div className="failure">
          <p role="alert">{error}</p>
          <button type="button" className="btn" onClick={reload}>Load again</button>
        </div>
      </div>
    );
  }
  if (!view) return <p className="script aside preparing" role="status">Opening the debate</p>;
  return <DebateThread view={view} onRetry={retry} retrying={retrying} retryError={retryError} reconnecting={reconnecting} />;
}
