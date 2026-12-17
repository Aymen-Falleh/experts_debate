"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { castName, roleLabel } from "@/lib/roles";
import type { DebateView } from "@/lib/types";
import { messageOf, stageOf, stanceBefore, STANCE_WORD, TOTAL_ROUNDS } from "@/lib/view";
import { RoleMark } from "./icons";
import { Speech } from "./Speech";
import { Verdict } from "./Verdict";

const NUMBER = ["", "one", "two", "three", "four"];
const ACT_SUBJECT: Record<number, string> = { 1: "opening positions", 2: "rebuttals" };
const actTitle = (n: number) => `Act ${NUMBER[n] ?? n}: ${ACT_SUBJECT[n] ?? "further rebuttals"}`;
const LONG_IDEA = 180;

function Progress({ view }: { view: DebateView }) {
  const stage = stageOf(view);
  const at = stage === "casting" ? 0 : stage === "verdict" ? TOTAL_ROUNDS + 1 : stage === "over" ? 99 : stage;
  const steps = [
    { label: "Casting", href: "#cast" },
    ...Array.from({ length: TOTAL_ROUNDS }, (_, i) => ({ label: `Act ${NUMBER[i + 1]}`, href: `#act-${i + 1}` })),
    { label: "Verdict", href: "#verdict" },
  ];
  return (
    <nav className="progress" aria-label="Debate progress">
      <ol>
        {steps.map((s, i) => (
          <li key={s.label} data-state={i < at ? "done" : i === at ? "now" : "next"} aria-current={i === at ? "step" : undefined}>
            {i <= at ? <a href={s.href}>{s.label}</a> : <span>{s.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** "mixed, then against", "mixed in both acts", or "mixed so far" while act two is still to come. */
function stancePath(view: DebateView, agent: string, live: boolean): string {
  const track = view.rounds.flatMap((r) => {
    const m = messageOf(view, agent, r.round);
    return m?.availability === "unavailable" ? ["absent"] : m?.stance ? [STANCE_WORD[m.stance]] : [];
  });
  if (track.length === 0) return "yet to speak";
  if (live && track.length < TOTAL_ROUNDS) return `${track.join(", then ")} so far`;
  if (track.length > 1 && track.every((w) => w === track[0])) {
    return `${track[0]} in ${track.length === 2 ? "both" : "all"} acts`;
  }
  return track.join(", then ");
}

function Cast({ view, follow, onFollow }: { view: DebateView; follow: string | null; onFollow: (a: string | null) => void }) {
  const list = useRef<HTMLUListElement>(null);
  const live = stageOf(view) !== "over";
  function showEveryone() {
    // This button disappears, so hand focus back to the expert who was being followed.
    list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    onFollow(null);
  }
  return (
    <section id="cast" aria-labelledby="cast-title" className="cast">
      <h2 id="cast-title">Cast</h2>
      {view.selected.length === 0 ? (
        <p className="aside preparing">The moderator is choosing the experts</p>
      ) : (
        <>
          <ul ref={list}>
            {view.selected.map((a) => {
              return (
                <li key={a}>
                  <button type="button" aria-pressed={follow === a} onClick={() => onFollow(follow === a ? null : a)}>
                    <RoleMark agent={a} />
                    <span className="cast-name">{castName(a)}, {roleLabel(a)}</span>
                    <span className="leader" aria-hidden="true" />
                    <span className="cast-track">{stancePath(view, a, live)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="cast-hint">
            {follow ? (
              <>Following {roleLabel(follow)}. <button type="button" className="link" onClick={showEveryone}>Show everyone</button></>
            ) : (
              "Choose an expert to follow only their lines."
            )}
          </p>
        </>
      )}
    </section>
  );
}

interface Props {
  view: DebateView;
  /** Starts over after a failure, or finishes a paused debate. */
  onRetry?: () => void;
  retrying?: boolean;
  retryError?: string | null;
  reconnecting?: boolean;
}

export function DebateThread({ view, onRetry, retrying, retryError, reconnecting }: Props) {
  const [follow, setFollow] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const stage = stageOf(view);
  const live = stage !== "over";
  const paused = view.status === "paused";
  const long = view.idea.length > LONG_IDEA;

  const acts = new Set(view.rounds.map((r) => r.round));
  if (typeof stage === "number") acts.add(stage);
  const last = view.rounds.at(-1)?.messages.at(-1);

  return (
    <div className="script">
      <header>
        <Link className="link" href={`/debate/${view.id}`}>Watch it in the war room</Link>
        <h1 className={long ? "title title-long" : "title"}>
          {long && !expanded ? `${view.idea.slice(0, LONG_IDEA).trimEnd()}…` : view.idea}
        </h1>
        {long && (
          <button type="button" className="link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? "Show less" : "Show the full idea"}
          </button>
        )}
      </header>
      {view.status !== "failed" && <Progress view={view} />}
      {live && reconnecting && <p className="connection" role="alert">Connection lost. Reconnecting…</p>}
      {(live || view.selected.length > 0) && <Cast view={view} follow={follow} onFollow={setFollow} />}

      {[...acts].sort().map((n) => {
        const spoke = view.rounds.find((r) => r.round === n)?.messages.map((m) => m.agent) ?? [];
        // The cast order is fixed, so a live speech replaces its "preparing" line in place.
        const order = [...view.selected, ...spoke.filter((a) => !view.selected.includes(a))];
        return (
          <section key={n} id={`act-${n}`} className="act" aria-labelledby={`act-${n}-title`}>
            <h2 id={`act-${n}-title`}>{actTitle(n)}</h2>
            {order.map((a) => {
              const msg = messageOf(view, a, n);
              if (!msg && !live) return null;
              return (
                <Speech key={`${a}-${msg ? "said" : "waiting"}`} agent={a} msg={msg} live={live}
                  before={stanceBefore(view, a, n)} folded={follow !== null && follow !== a} />
              );
            })}
          </section>
        );
      })}

      {stage === "verdict" && <p id="verdict" className="aside preparing">The moderator is writing the verdict</p>}
      {view.verdict && <Verdict view={view} />}

      {(view.status === "failed" || paused) && (
        <div className="failure">
          <p role="alert">{view.error ?? "This debate stopped before it reached a verdict."}</p>
          {paused && retryError == null && <p>Only the missing answers will be requested.</p>}
          {onRetry && (
            <button type="button" className="btn" onClick={onRetry} disabled={retrying}>
              {retrying ? "Starting…" : paused ? "Finish this debate" : "Try again"}
            </button>
          )}
          {retryError && <p role="alert">{retryError}</p>}
        </div>
      )}

      <p className="sr-only" role="status">
        {stage === "casting" && "The moderator is choosing the experts."}
        {typeof stage === "number" && (last ? `${roleLabel(last.agent)} ${last.availability === "ok" ? "has spoken" : "is unavailable this round"}. ${actTitle(stage)} in progress.` : `${actTitle(stage)} in progress.`)}
        {stage === "verdict" && "The moderator is writing the verdict."}
        {view.status === "completed" && "The debate is finished."}
        {paused && "The debate is paused."}
      </p>
    </div>
  );
}
