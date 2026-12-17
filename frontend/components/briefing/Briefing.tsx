"use client";

/* eslint-disable @next/next/no-img-element -- local images, already sized and compressed */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createDebate } from "@/lib/api";
import { checkBrief, nextAsk } from "@/lib/brief";
import { rememberId } from "@/lib/history";
import { MODERATOR, ROLES } from "@/lib/roles";
import { HistoryDrawer } from "../HistoryDrawer";
import { addLinks, LinkChips } from "./LinkChips";

const MIN = 10;
const MAX = 4000;
export const EXAMPLES = [
  {
    name: "Leftover food", teaser: "Surprise bags from restaurants, for students",
    idea: "An app selling restaurants' end-of-day leftover food as discounted surprise bags to students in Tunis, with a 20% fee on each bag.",
  },
  {
    name: "Maths tutor", teaser: "An AI tutor on WhatsApp, $3 a month",
    idea: "A WhatsApp-based AI maths tutor for high-school students in North Africa who can't afford private lessons, free tier plus a $3/month premium plan.",
  },
  {
    name: "Balloon flights", teaser: "Near-space tourism at $15,000 a seat",
    idea: "Bookable stratospheric balloon flights for tourists from Spain, 6 passengers per flight at $15,000 each, for people who want to see the curve of the Earth without a rocket.",
  },
];
const TABLE = [MODERATOR, ...Object.keys(ROLES)];
const ACCENT: Record<string, string> = { [MODERATOR]: "#f2ead8", ...Object.fromEntries(Object.entries(ROLES).map(([k, r]) => [k, r.accent])) };

function Check({ met }: { met: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {met ? <path d="M3.5 8.5l3 3 6-7" /> : <circle cx="8" cy="8" r="5.5" strokeDasharray="2.6 2.4" />}
    </svg>
  );
}

/** The briefing: write the idea, see what it still lacks, meet who may judge it. */
export function Briefing() {
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [links, setLinks] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ideaRef = useRef<HTMLTextAreaElement>(null);
  const linksRef = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  const length = idea.trim().length;
  const missing = MIN - length;
  const checks = checkBrief(idea);
  const ask = nextAsk(checks);
  const hint = length > 0 && missing > 0 ? `${missing} more characters needed`
    : length === 0 ? "A sentence or two is enough. The more you say about the customer and the price, the sharper the debate."
    : ask ? `Sharper with one more thing: ${ask}` : "That's a clear brief. The experts have what they need.";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (missing > 0) {
      setError(`Describe your idea in at least ${MIN} characters.`);
      ideaRef.current?.focus();
      return;
    }
    // A link still being typed counts, as long as it is valid.
    const added = draft.trim() ? addLinks(links, draft) : { links, rest: "", error: null };
    if (added.error) {
      setLinks(added.links);
      setDraft(added.rest);
      setLinkError(added.error);
      setError(added.error);
      linksRef.current?.focus();
      return;
    }
    setLinks(added.links);
    setDraft("");
    setBusy(true);
    setError(null);
    try {
      const { id } = await createDebate(idea.trim(), added.links);
      rememberId(id);
      router.push(`/debate/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The debate could not be started. Try again.");
      setBusy(false);
    }
  }

  function pickExample(text: string) {
    setIdea(text);
    setError(null);
    const field = ideaRef.current;
    field?.focus({ preventScroll: true });
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;
    field?.scrollIntoView?.({ block: "center", behavior: still ? "auto" : "smooth" });
  }

  // The room leans a little towards the pointer.
  function lean(e: React.PointerEvent) {
    if (e.pointerType !== "mouse") return;
    const { clientX: x, clientY: y } = e;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      root.current?.style.setProperty("--px", (x / innerWidth - 0.5).toFixed(3));
      root.current?.style.setProperty("--py", (y / innerHeight - 0.5).toFixed(3));
    });
  }

  return (
    <div ref={root} className="briefing" data-calling={busy} onPointerMove={lean}
      style={{ "--lit": Math.min(length / 220, 1).toFixed(2) } as React.CSSProperties}>
      <div className="briefing-scene" aria-hidden="true">
        <img src="/img/room.webp" alt="" width={1920} height={1047} fetchPriority="high" />
        <div className="briefing-lamp" />
        <div className="briefing-haze" />
      </div>

      <header className="briefing-top">
        <Link href="/new" className="wordmark">Experts Debate</Link>
        <HistoryDrawer />
      </header>

      <main id="page" className="briefing-body">
        <form className="briefing-desk" onSubmit={submit} noValidate>
          <h1>Bring an idea into the war room</h1>
          <p className="briefing-lede">Experts research it on the web, argue it out in two rounds, and leave you with a decision, what to fix and a test to run.</p>

          <div className="brief">
            <label htmlFor="idea" className="sr-only">Your idea</label>
            <textarea ref={ideaRef} id="idea" value={idea} onChange={(e) => setIdea(e.target.value)} rows={4} maxLength={MAX}
              className={idea.length > 220 ? "idea-input idea-long" : "idea-input"} aria-describedby="idea-hint idea-checks"
              placeholder="Your idea: what is it, who is it for, where, and at what price?"
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
            <div className="brief-foot">
              <ul id="idea-checks" className="brief-checks" aria-label="What your idea covers">
                {checks.map((c) => (
                  <li key={c.key} data-met={c.met}><Check met={c.met} />{c.label}<span className="sr-only">{c.met ? ": covered" : ": not yet"}</span></li>
                ))}
              </ul>
              <p id="idea-hint" className="hint" aria-live="polite">{hint}</p>
            </div>
            <LinkChips ref={linksRef} links={links} draft={draft} onDraft={setDraft} onLinks={setLinks} error={linkError} onError={setLinkError} />
          </div>

          {error && <p role="alert" className="briefing-error">{error}</p>}
          <div className="briefing-go">
            <button type="submit" disabled={busy} className="btn btn-large">{busy ? "Calling the table…" : "Open the war room"}</button>
            <p className="hint"><span className="kbd-hint"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> also starts it. </span>Research takes about a minute; free model limits allow a few debates an hour.</p>
          </div>

          <section className="examples" aria-labelledby="examples-title">
            <h2 id="examples-title">No idea to hand? Try one of these</h2>
            <ul>
              {EXAMPLES.map((x) => (
                <li key={x.name}>
                  <button type="button" onClick={() => pickExample(x.idea)}>
                    <strong>{x.name}</strong><span>{x.teaser}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </form>

        <section className="table-cast" aria-labelledby="table-title">
          <h2 id="table-title">Who may sit at the table</h2>
          <p>Vera chairs every debate and picks two to five of the others for your idea.</p>
          <ul>
            {TABLE.map((id, i) => (
              <li key={id} style={{ "--accent": ACCENT[id], "--i": i } as React.CSSProperties}>
                <img src={`/cast/portraits/${id}.webp`} alt="" width={64} height={64} />
                <div>
                  <strong>{id === MODERATOR ? "Vera" : ROLES[id].name}</strong>
                  <span>{id === MODERATOR ? "Moderator. Has the last word" : `${ROLES[id].label}. ${ROLES[id].trait}`}</span>
                  <q>{id === MODERATOR ? "So what do we tell them to do?" : ROLES[id].looksFor}</q>
                </div>
              </li>
            ))}
          </ul>
          <p className="table-status" role="status">{busy ? "Calling the table…" : ""}</p>
        </section>
      </main>
    </div>
  );
}
