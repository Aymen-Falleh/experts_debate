/* eslint-disable @next/next/no-img-element -- small local portraits; nothing to optimise */
import type { ReactNode } from "react";
import { castName, ROLES, roleLabel } from "@/lib/roles";
import { type SiteGroup, sourceGroups, sureWord, tally, votes } from "@/lib/report";
import { siteOf } from "@/lib/sources";
import type { DebateView, Source, Stance, VerdictPoint } from "@/lib/types";
import { DECISION, STANCE_WORD } from "@/lib/view";

const accent = (agent: string) => ({ "--accent": ROLES[agent]?.accent ?? "#f2ead8" }) as React.CSSProperties;
const TICKS = 20;

export function SourceLink({ source, className }: { source: Source; className?: string }) {
  return <a className={className} href={source.url} target="_blank" rel="noreferrer noopener" title={source.title || source.url}>{siteOf(source.url)}</a>;
}

function Portrait({ agent, size }: { agent: string; size: number }) {
  return <img className="cf-face" src={`/cast/portraits/${agent}.webp`} alt="" width={size} height={size} />;
}

function Confidence({ value, note }: { value: number; note: string | null }) {
  const pct = Math.round(value * 100);
  const lit = Math.round(value * TICKS);
  return (
    <div className="cf-sure">
      <p><strong>{pct}%</strong> <span>{sureWord(value)}</span></p>
      <div role="meter" aria-label="Confidence" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${pct}%, ${sureWord(value).toLowerCase()}`}>
        {Array.from({ length: TICKS }, (_, i) => <i key={i} data-lit={i < lit} style={{ "--t": i } as React.CSSProperties} />)}
      </div>
      {note && <p className="cf-note">{note}</p>}
    </div>
  );
}

const StanceWord = ({ s }: { s: Stance }) => <span className="cf-stance" data-stance={s}>{STANCE_WORD[s]}</span>;

function Votes({ view }: { view: DebateView }) {
  const list = votes(view).filter((x) => x.last);
  if (list.length === 0) return null;
  return (
    <section className="cf-votes" aria-labelledby="cf-votes-title">
      <div className="cf-head">
        <h3 id="cf-votes-title">How the table voted</h3>
        <p>{tally(list)}</p>
      </div>
      <ul>
        {list.map((x, i) => (
          <li key={x.agent} style={{ ...accent(x.agent), "--i": i } as React.CSSProperties} data-changed={x.changed}>
            <Portrait agent={x.agent} size={56} />
            <div>
              <strong>{castName(x.agent)}</strong>
              <span>{roleLabel(x.agent)}</span>
              <p>
                {x.changed && x.first && <><span className="cf-was"><StanceWord s={x.first} /></span><span className="cf-arrow" aria-hidden="true"> → </span><span className="sr-only">, then </span></>}
                <span className="cf-now"><StanceWord s={x.last!} /></span>
              </p>
              {x.changed && <em>Changed their mind</em>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Point({ p, order }: { p: VerdictPoint; order: number }) {
  return (
    <li style={{ ...accent(p.expert), "--i": order } as React.CSSProperties}>
      <Portrait agent={p.expert} size={44} />
      <div>
        <p>{p.text}</p>
        <small>
          {castName(p.expert)}, {roleLabel(p.expert)}
          {p.source ? <SourceLink className="cf-chip" source={p.source} /> : <span className="cf-own">own judgement</span>}
        </small>
      </div>
    </li>
  );
}

function Sides({ pros, cons }: { pros: VerdictPoint[]; cons: VerdictPoint[] }) {
  if (pros.length + cons.length === 0) return null;
  return (
    <section className="cf-sides" aria-label="For and against">
      <div className="cf-balance" aria-hidden="true">
        <i style={{ flexGrow: pros.length || 0.0001 }} /><i style={{ flexGrow: cons.length || 0.0001 }} />
      </div>
      <div className="cf-pros">
        <h3>For <span>{pros.length}</span></h3>
        <ul>{pros.map((p, i) => <Point key={p.text} p={p} order={i * 2} />)}</ul>
        {pros.length === 0 && <p className="cf-empty">Nobody made a case for it.</p>}
      </div>
      <div className="cf-cons">
        <h3>Against <span>{cons.length}</span></h3>
        <ul>{cons.map((p, i) => <Point key={p.text} p={p} order={i * 2 + 1} />)}</ul>
        {cons.length === 0 && <p className="cf-empty">Nobody made a case against it.</p>}
      </div>
    </section>
  );
}

function SiteList({ groups }: { groups: SiteGroup[] }) {
  return (
    <div className="cf-sites">
      {groups.map((g) => (
        <section key={g.site} aria-label={g.site}>
          <h4>{g.site} {g.pages.length > 1 && <span>{g.pages.length}</span>}</h4>
          <ul>{g.pages.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener">{s.title || s.url}</a></li>)}</ul>
        </section>
      ))}
    </div>
  );
}

const pages = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

function Sources({ view, open }: { view: DebateView; open: boolean }) {
  const { cited, citedCount, read, readCount } = sourceGroups(view);
  if (citedCount + readCount === 0) return null;
  const title = citedCount ? `Sources: ${pages(citedCount)} cited${readCount ? `, ${readCount} more read` : ""}` : `Sources: ${pages(readCount)} read`;
  return (
    <details className="cf-sources" open={open || undefined}>
      <summary>{title}</summary>
      <p className="cf-note">A link shows where a claim came from. It does not prove the claim.</p>
      {citedCount > 0 && <SiteList groups={cited} />}
      {readCount > 0 && (citedCount > 0 ? (
        <details className="cf-read">
          <summary>The other {pages(readCount)} they read</summary>
          <SiteList groups={read} />
        </details>
      ) : <SiteList groups={read} />)}
    </details>
  );
}

interface Props {
  view: DebateView;
  /** "room": over the 3D scene, staged; "paper": a plain page to print. */
  mode: "room" | "paper";
  actions?: ReactNode;
}

/** The case file: what was decided and how sure, who voted how, both sides, what to do next, and the sources. */
export function CaseFile({ view, mode, actions }: Props) {
  const v = view.verdict!;
  const of = (side: VerdictPoint["side"]) => v.points?.filter((p) => p.side === side).slice(0, 3) ?? [];
  const pros = of("pro"), cons = of("con"), reasons = of("reason"), fixes = of("fix");
  const decision = v.decision ?? null;
  const silent = view.selected.filter((a) => !view.rounds.some((r) => r.messages.some((m) => m.agent === a && m.availability === "ok")));
  const note = silent.length ? `Lowered because ${silent.map(castName).join(" and ")} never answered.` : null;

  return (
    <section className={`cf cf-${mode}`} aria-labelledby="report-title" data-decision={decision ?? "none"}>
      <header className="cf-top">
        <p className="cf-idea">{view.idea}</p>
        <div className="cf-decision">
          <h2 id="report-title">{decision ? DECISION[decision] : "The verdict"}</h2>
          <p>{v.verdict}</p>
        </div>
        <Confidence value={v.confidence} note={note} />
      </header>

      <Votes view={view} />
      <Sides pros={pros} cons={cons} />

      {(fixes.length > 0 || v.first_test) && (
        <section className="cf-plan" aria-label="What to do next">
          {fixes.length > 0 && (
            <div>
              <h3>{decision === "no_go" ? "What would have to change" : "Fix first"}</h3>
              <ol>{fixes.map((p) => <li key={p.text}><p>{p.text}</p><small>{castName(p.expert)}</small></li>)}</ol>
            </div>
          )}
          {v.first_test && (
            <div className="cf-test">
              <h3>Your first test</h3>
              <p>{v.first_test}</p>
              <small>Run it before you write any code.</small>
            </div>
          )}
        </section>
      )}

      {(reasons.length > 0 || v.dissent_summary) && (
        <div className="cf-why">
          {reasons.length > 0 && (
            <section aria-labelledby="cf-why-title">
              <h3 id="cf-why-title">Why</h3>
              <ul>{reasons.map((p) => <li key={p.text}>{p.text}{p.source && <> <SourceLink className="cf-chip" source={p.source} /></>}</li>)}</ul>
            </section>
          )}
          {v.dissent_summary && (
            <section aria-labelledby="cf-against-title">
              <h3 id="cf-against-title">The strongest case against</h3>
              <blockquote>{v.dissent_summary}</blockquote>
            </section>
          )}
        </div>
      )}

      <Sources view={view} open={mode === "paper"} />
      {actions && <footer className="cf-actions">{actions}</footer>}
    </section>
  );
}
