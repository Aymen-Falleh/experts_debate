"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createDebate } from "@/lib/api";
import { rememberId } from "@/lib/history";
import { ROLES } from "@/lib/roles";
import { RoleMark } from "./icons";

const MIN = 10;
const MAX = 4000;
const MAX_LINKS = 3;
const EXAMPLES = [
  { name: "Leftover food", idea: "An app selling restaurants' end-of-day leftover food as discounted surprise bags to students, with a 20% fee." },
  { name: "Maths tutor", idea: "A WhatsApp-based AI maths tutor for high-school students in North Africa, free tier plus a $3/month premium plan." },
  { name: "Balloon flights", idea: "Bookable stratospheric balloon flights for tourists, 6 passengers per flight at $15,000 each." },
];

export function NewDebateForm() {
  const router = useRouter();
  const [idea, setIdea] = useState("");
  const [links, setLinks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linkList = links.split("\n").map((l) => l.trim()).filter(Boolean);
  const linkError =
    linkList.length > MAX_LINKS ? `Use at most ${MAX_LINKS} links.`
    : linkList.some((l) => !/^https?:\/\/\S+$/.test(l)) ? "Start each link with https://"
    : null;
  const missing = MIN - idea.trim().length;
  const ideaRef = useRef<HTMLTextAreaElement>(null);
  const linksRef = useRef<HTMLTextAreaElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (missing > 0) {
      setError(`Describe your idea in at least ${MIN} characters.`);
      ideaRef.current?.focus();
      return;
    }
    if (linkError) {
      setError(linkError);
      linksRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { id } = await createDebate(idea.trim(), linkList);
      rememberId(id);
      router.push(`/debate/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The debate could not be started. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="opening">
      <form onSubmit={submit}>
        <h1>Put your idea on stage</h1>
        <label>
          <span>Your idea</span>
          <textarea ref={ideaRef} value={idea} onChange={(e) => setIdea(e.target.value)} rows={3} maxLength={MAX}
            className={idea.length > 120 ? "idea-input idea-long" : "idea-input"}
            placeholder="What is it, and who is it for?" aria-describedby="idea-hint" />
        </label>
        <p id="idea-hint" className="hint">
          {idea.length > 0 && missing > 0 ? `${missing} more characters needed` : `${idea.length} of ${MAX} characters`}
        </p>
        <div className="examples">
          <span>Or try</span>
          {EXAMPLES.map((x) => (
            <button key={x.name} type="button" className="btn-quiet" onClick={() => setIdea(x.idea)}>{x.name}</button>
          ))}
        </div>
        <label>
          <span>Links for the experts to read (optional)</span>
          <textarea ref={linksRef} value={links} onChange={(e) => setLinks(e.target.value)} rows={2} placeholder="https://"
            aria-invalid={!!linkError} aria-describedby="links-hint" />
        </label>
        <p id="links-hint" aria-live="polite" className={linkError ? "hint text-against" : "hint"}>{linkError ?? `One per line, up to ${MAX_LINKS}`}</p>
        {error && <p role="alert" className="text-against">{error}</p>}
        <button type="submit" disabled={busy} className="btn btn-large">{busy ? "Starting…" : "Start debate"}</button>
        <p className="hint">Usually takes about a minute. It runs on free model quotas, so debates per hour are limited.</p>
      </form>
      <section className="company" aria-labelledby="company-title">
        <h2 id="company-title">Who might be cast</h2>
        <dl>
          {Object.entries(ROLES).map(([id, r]) => (
            <div key={id}>
              <dt><RoleMark agent={id} />{r.label}</dt>
              <dd>{r.looksFor}</dd>
            </div>
          ))}
        </dl>
        <p>The moderator casts two to five of them. They speak, answer each other, then you get a verdict.</p>
      </section>
    </div>
  );
}
