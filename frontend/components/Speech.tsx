import { useState } from "react";
import { roleLabel } from "@/lib/roles";
import type { AgentMsg, Stance } from "@/lib/types";
import { STANCE_WORD } from "@/lib/view";
import { RoleMark } from "./icons";

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** A stance as a stage direction: "(against)", or "(was mixed, now against)" after a change of mind. */
export function StanceNote({ stance, before }: { stance: Stance; before?: Stance | null }) {
  const changed = before && before !== stance;
  return (
    <span className={`stance stance-${stance}`}>
      ({changed ? `was ${STANCE_WORD[before]}, now ${STANCE_WORD[stance]}` : STANCE_WORD[stance]})
    </span>
  );
}

interface Props {
  agent: string;
  msg?: AgentMsg;
  before?: Stance | null;
  /** Reduced to one line because the reader is following someone else. */
  folded?: boolean;
  live?: boolean;
}

export function Speech({ agent, msg, before, folded, live }: Props) {
  const name = roleLabel(agent);
  const [uncovered, setUncovered] = useState(false); // so unfolding does not replay the entrance
  const missing = msg?.availability === "unavailable";
  return (
    <article aria-label={`${name} position`} className={`speech ${folded ? "speech-folded" : ""}`}>
      <header className="speech-name">
        <RoleMark agent={agent} />
        <h3>{name}</h3>
        {msg?.stance && <StanceNote stance={msg.stance} before={before} />}
      </header>

      {!msg && <p className="aside preparing">{folded ? "Preparing" : "Preparing an answer"}</p>}
      {missing && (
        <p className="aside">{folded ? "Unavailable this round" : "Unavailable this round. The debate went on without this expert."}</p>
      )}
      {msg && !missing && !folded && (
        <div className={live && !uncovered ? "speech-body enter" : "speech-body"} onAnimationEnd={() => setUncovered(true)}>
          <p className="whitespace-pre-wrap">{msg.content}</p>
          {!!msg.reasons?.length && (
            <details>
              <summary>{msg.reasons.length === 1 ? "Main reason" : `${msg.reasons.length} reasons`}</summary>
              <ul>{msg.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      {msg?.model?.startsWith("gemini") && !folded && (
        <p className="answered-by">Answered by Gemini, because the Groq quota was used up</p>
      )}
      {msg?.researched && !missing && !folded && (
        <aside className="speech-note" aria-label={`${name} sources`}>
          <p>{msg.sources?.length ? "Researched on the web" : "Researched on the web; no pages were listed"}</p>
          {!!msg.sources?.length && (
            <ul>
              {msg.sources.slice(0, 3).map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noreferrer noopener" title={s.title || s.url}>{host(s.url)}</a>
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}
    </article>
  );
}
