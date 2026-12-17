"use client";

import type { Ref } from "react";
import { LINK, splitLinks } from "@/lib/brief";
import { siteOf } from "@/lib/sources";
import { UiIcon } from "../icons";

export const MAX_LINKS = 3;

interface Props {
  links: string[];
  draft: string;
  onDraft: (s: string) => void;
  onLinks: (l: string[]) => void;
  error: string | null;
  onError: (e: string | null) => void;
  ref?: Ref<HTMLInputElement>;
}

/** Adds the typed or pasted links that are valid; returns the problem with the rest, if any. */
export function addLinks(links: string[], text: string): { links: string[]; rest: string; error: string | null } {
  const next = [...links];
  const rest: string[] = [];
  let error: string | null = null;
  for (const l of splitLinks(text)) {
    if (!LINK.test(l)) { rest.push(l); error ??= "Start each link with https://"; continue; }
    if (next.includes(l)) continue;
    if (next.length >= MAX_LINKS) { rest.push(l); error ??= `Use at most ${MAX_LINKS} links.`; continue; }
    next.push(l);
  }
  return { links: next, rest: rest.join(" "), error };
}

/** Links for the experts to read, as removable chips. Enter, comma or paste adds them. */
export function LinkChips({ links, draft, onDraft, onLinks, error, onError, ref }: Props) {
  const full = links.length >= MAX_LINKS;
  function commit(text: string) {
    const r = addLinks(links, text);
    onLinks(r.links);
    onDraft(r.rest);
    onError(r.error);
  }
  return (
    <div className="links">
      <label htmlFor="links">Links for the experts to read <span>(optional)</span></label>
      <div className="links-field" data-invalid={!!error}>
        {links.map((l) => (
          <span key={l} className="link-chip" title={l}>
            {siteOf(l)}
            <button type="button" aria-label={`Remove link ${siteOf(l)}`} onClick={() => { onLinks(links.filter((x) => x !== l)); onError(null); }}>
              <UiIcon name="close" className="size-3.5" />
            </button>
          </span>
        ))}
        <input ref={ref} id="links" type="url" inputMode="url" autoComplete="off" value={draft}
          placeholder={full ? "That's three, the most they read" : links.length ? "Another link" : "https://"}
          disabled={full && !draft} aria-invalid={!!error} aria-describedby="links-hint"
          onChange={(e) => { onDraft(e.target.value); if (error) onError(null); }}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === ",") && draft.trim()) { e.preventDefault(); commit(draft); }
            if (e.key === "Backspace" && !draft && links.length) onLinks(links.slice(0, -1));
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (/\s|,/.test(text.trim())) { e.preventDefault(); commit(`${draft} ${text}`); }
          }}
          onBlur={() => draft.trim() && commit(draft)} />
      </div>
      <p id="links-hint" aria-live="polite" className={error ? "hint text-against" : "hint"}>
        {error ?? `Press Enter after each one. Up to ${MAX_LINKS}: your site, a competitor, a market report.`}
      </p>
    </div>
  );
}
