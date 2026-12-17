"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Component, type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { speechUrl } from "@/lib/api";
import { castName, ROLES, roleLabel } from "@/lib/roles";
import { absentIn, type Beat, buildScript, thinkingIn } from "@/lib/stage/script";
import { RoomSound } from "@/lib/stage/sound";
import { VoicePlayer } from "@/lib/stage/voice";
import type { Line } from "@/lib/types";
import { useDebate } from "@/lib/useDebate";
import { StanceNote } from "../Speech";
import { ACTING, CAST, seating } from "./cast";
import { castingShot, hold, lineShot, newDirection, openingShot, quiet, setThinking, setVoice, sideOf, thinkingShot, verdictShot, wideShot } from "./direction";
import { HistoryDrawer } from "../HistoryDrawer";
import { Report, SourceLink } from "./Report";

const Stage = dynamic(() => import("./Stage"), { ssr: false });

const ACT_TITLE: Record<number, string> = { 1: "Opening positions", 2: "The clash" };
const ACT_SECONDS = 2.8;
/** If a voice takes longer than this to arrive, the line plays with subtitles only. */
const VOICE_PATIENCE_MS = 14_000;

const WAITING: Record<"casting" | "verdict", string> = {
  casting: "Choosing who should judge this",
  verdict: "The moderator is weighing it up",
};

const never = () => () => {};
let renders3d: boolean | null = null;
/** Asked once: every probe opens a graphics context, and browsers only allow a few. */
function canRender3d(): boolean {
  if (renders3d === null) {
    const gl = document.createElement("canvas").getContext("webgl2");
    renders3d = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return renders3d;
}

/** If the 3D scene cannot start, the debate is still there to read. */
class Fallback extends Component<{ children: ReactNode; onFail: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const nextLabel = (b: Beat | undefined, now: Beat | undefined): string => {
  if (!b) return now?.kind === "wait" ? "Working on it…" : "Next";
  if (b.kind === "line") return now?.kind === "line" && now.line.speaker === b.line.speaker ? "Next" : `Next: ${castName(b.line.speaker)}`;
  if (b.kind === "casting") return "Meet the panel";
  if (b.kind === "act") return b.round === 1 ? "Start the debate" : `Begin round ${b.round}`;
  if (b.kind === "report") return "See the report";
  return "Next";
};

/** Words light up as they are spoken. */
function Subtitle({ text, said }: { text: string; said: number }) {
  return (
    <p className="room-line" aria-hidden="true">
      {text.split(/\s+/).map((w, i) => <span key={i} data-said={i < said}>{w} </span>)}
    </p>
  );
}

/** How many words have begun at this point of the line. */
function wordsBegun(text: string, progress: number): number {
  return text.slice(0, Math.round(progress * text.length) + 6).split(/\s+/).length;
}

export function Room({ id }: { id: string }) {
  const router = useRouter();
  const { view, error, reload, reconnecting, retry, retrying, retryError } = useDebate(id);
  const supported = useSyncExternalStore(never, canRender3d, () => true);
  const still = useSyncExternalStore(never, () => matchMedia("(prefers-reduced-motion: reduce)").matches, () => false);
  const [ready, setReady] = useState(false);
  const [at, setAt] = useState(-1); // -1: waiting for the first click, which also allows sound
  const [said, setSaid] = useState(0); // words of the current line
  const [finished, setFinished] = useState(false);
  const [face, setFace] = useState<string | null>(null); // whose name card is up during the casting
  const [muted, setMuted] = useState(false);
  const [auto, setAuto] = useState(false);
  const [direction] = useState(newDirection);
  const [voice] = useState(() => new VoicePlayer());
  const sound = useRef<RoomSound | null>(null);
  const shot = useRef<ReturnType<typeof openingShot> | null>(null);

  const toTranscript = useCallback(() => router.replace(`/debate/${id}/transcript`), [id, router]);
  useEffect(() => { if (!supported) toTranscript(); }, [supported, toTranscript]);

  const beats = useMemo(() => (view ? buildScript(view) : []), [view]);
  const cast = useMemo(() => view?.selected.join(",") ?? "", [view]); // stable, so a new answer does not re-seat everyone
  const selected = useMemo(() => cast.split(",").filter(Boolean), [cast]);
  const places = useMemo(() => seating(selected), [selected]);
  const beat: Beat | undefined = beats[at];
  const key = beat?.id;
  const round = beat && "round" in beat ? beat.round : 1;
  const absentKey = view ? absentIn(view, Math.max(1, round)).join(",") : "";
  const absent = useMemo(() => absentKey.split(",").filter(Boolean), [absentKey]);
  const thinkers = view ? thinkingIn(view, beat).join(",") : "";

  const go = useCallback((to: number) => {
    voice.unlock();
    if (!sound.current && voice.ctx && voice.out) {
      sound.current = new RoomSound(voice.ctx, voice.out);
      sound.current.start();
    }
    const n = Math.max(0, Math.min(beats.length - 1, to));
    setSaid(0);
    setFinished(false);
    setFace(null);
    setAt(n);
  }, [beats, voice]);

  // Have this line and the next two ready. Also runs when new lines arrive while we wait.
  const upcoming = beats.slice(Math.max(0, at), at + 3).flatMap((b) => (b.kind === "line" && b.recorded ? [speechUrl(id, b.round, b.index)] : [])).join(" ");
  useEffect(() => { if (at >= 0) voice.prepare(upcoming.split(" ").filter(Boolean)); }, [at, upcoming, voice]);

  // Play the current beat. Keyed by its id: live updates must not restart what is on stage.
  const now = useRef({ beat, places, selected, thinkers });
  useEffect(() => { now.current = { beat, places, selected, thinkers }; });
  useEffect(() => {
    const { beat, places, selected, thinkers } = now.current;
    if (!beat) return;
    let live = true;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const s = sound.current;
    const done = (after: number) => timers.push(setTimeout(() => live && setFinished(true), still ? 400 : after * 1000));
    const replace = (tl: ReturnType<typeof openingShot>) => { shot.current?.kill(); shot.current = tl; return tl; };
    voice.stop();
    quiet(direction);
    if (beat.kind !== "wait") setThinking(direction, []);

    async function play(b: Extract<Beat, { kind: "line" }>) {
      const url = b.recorded ? speechUrl(id, b.round, b.index) : null;
      const words = b.line.text.split(/\s+/).length / 2.7;
      const within = (ms: number) => new Promise<undefined>((r) => timers.push(setTimeout(() => r(undefined), ms)));
      const start = (seconds: number) => replace(lineShot(direction, places, b.line, b.index, seconds, still));
      const loading = url ? voice.load(url) : Promise.resolve(null);
      let speech = await Promise.race([loading, within(250)]);
      if (!live) return;
      start(speech?.audio.duration ?? words);
      if (speech === undefined) {
        // Still being recorded: the speaker is already in the picture, drawing breath.
        hold(direction, true);
        speech = await Promise.race([loading, within(VOICE_PATIENCE_MS)]);
        if (!live) return;
        hold(direction, false);
      }
      s?.setTension(ACTING[b.line.mood].heat);
      if (b.line.source) s?.paper();
      const ended = await voice.speak(speech ? url : null, b.line.text, sideOf(direction, places[b.line.speaker]), (f) => {
        setVoice(direction, f);
        setSaid(wordsBegun(b.line.text, f.progress)); // the same number again costs nothing
      });
      if (ended && live) { quiet(direction); setFinished(true); }
    }

    switch (beat.kind) {
      case "opening": s?.boom(); done(replace(openingShot(direction, still)).duration()); break;
      case "casting": done(replace(castingShot(direction, places, ["moderator", ...selected], still, (a) => { setFace(a); if (a) sound.current?.lamp(); })).duration()); break;
      case "act": s?.boom(); s?.setTension(beat.round > 1 ? 0.6 : 0.2); replace(wideShot(direction, still)); done(ACT_SECONDS); break;
      case "wait": replace(thinkingShot(direction, thinkers.split(",").filter(Boolean), still)); s?.setTension(0.35); break;
      case "line": void play(beat); break;
      case "report": s?.verdict(); s?.setTension(0); replace(verdictShot(direction, still)); break;
      case "stopped": replace(wideShot(direction, still)); s?.setTension(0); break;
    }
    return () => { live = false; timers.forEach(clearTimeout); voice.stop(); };
  }, [key, direction, id, still, voice]);

  useEffect(() => () => { shot.current?.kill(); voice.stop(); sound.current?.stop(); void voice.ctx?.close(); }, [voice]);

  // While waiting, each answer that arrives dims one person's light.
  const waiting = beat?.kind === "wait";
  const working = useRef(0);
  useEffect(() => {
    if (!waiting) return;
    const list = thinkers.split(",").filter(Boolean);
    if (list.length < working.current) sound.current?.arrive();
    working.current = list.length;
    setThinking(direction, list);
  }, [waiting, thinkers, direction]);

  // Round titles move on by themselves; everything else does only on auto-play.
  const hasNext = at >= 0 && at < beats.length - 1;
  const moveOn = finished && hasNext && (auto || beat?.kind === "act");
  useEffect(() => {
    if (!moveOn) return;
    const t = setTimeout(() => go(at + 1), beat?.kind === "line" ? 450 : 0);
    return () => clearTimeout(t);
  }, [moveOn, at, go, beat?.kind]);

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (!ready || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement).closest("button, a") && (e.key === " " || e.key === "Enter")) return;
      if (e.key === "ArrowRight" || e.key === " ") { e.preventDefault(); if (at < beats.length - 1) go(at + 1); }
      if (e.key === "ArrowLeft" && at > 0) go(at - 1);
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [at, beats.length, go, ready]);

  const onReady = useCallback(() => setReady(true), []);
  const onPoint = useCallback((i: number) => sound.current?.tick(i), []);

  if (error) {
    return <div className="room-message"><p role="alert">{error}</p><button type="button" className="btn" onClick={reload}>Load again</button></div>;
  }

  const line: Line | null = beat?.kind === "line" ? beat.line : null;
  const reportAt = beats.findIndex((b) => b.kind === "report");
  const missing = beat?.kind === "line" ? selected.filter((a) => absent.includes(a)) : [];

  return (
    <main className="room" data-beat={beat?.kind ?? "gate"}>
      {view && supported && (
        <div className="room-canvas">
          <Fallback onFail={toTranscript}>
            <Stage idea={view.idea} selected={selected} absent={absent} direction={direction} still={still} onReady={onReady} />
          </Fallback>
        </div>
      )}

      <header className="room-top">
        <div>
          <Link href="/new">New idea</Link>
          <span className="max-md:hidden"><HistoryDrawer /></span>
        </div>
        <div>
          {at >= 0 && <button type="button" aria-pressed={auto} onClick={() => setAuto(!auto)}>{auto ? "Auto-play on" : "Auto-play off"}</button>}
          <button type="button" aria-pressed={muted} onClick={() => { setMuted(!muted); voice.setMuted(!muted); }}>{muted ? "Sound off" : "Sound on"}</button>
          <Link href={`/debate/${id}/transcript`}>Transcript</Link>
        </div>
      </header>

      {at < 0 && (
        <div className="room-gate">
          <h1>{view?.idea ?? "Opening the room"}</h1>
          <button type="button" className="room-next" disabled={!ready} onClick={() => go(0)}>{ready ? "Enter the war room" : "Setting the lights…"}</button>
          <p>Best with sound on</p>
        </div>
      )}

      {face && (
        <div className="room-card" key={face} style={{ "--accent": CAST[face]?.accent } as React.CSSProperties}>
          <h2>{castName(face)}</h2>
          <p>{roleLabel(face)}</p>
          <p>{ROLES[face]?.trait ?? "Has the last word"}</p>
        </div>
      )}

      {beat?.kind === "act" && (
        <div className="room-act" key={beat.id}><h2>Round {beat.round}</h2><p>{ACT_TITLE[beat.round] ?? "Once more"}</p></div>
      )}

      {beat?.kind === "wait" && (
        <div className="room-wait">
          <p role="status">
            {beat.for !== "round" ? WAITING[beat.for]
              : !thinkers ? "Everyone has answered. Setting the scene"
              : beat.round === 1 ? "The panel is searching the web and reading" : "They are preparing their replies"}
          </p>
          {beat.for === "round" && (
            <ul>
              {selected.map((a) => {
                const busy = thinkers.split(",").includes(a);
                return <li key={a} data-busy={busy} style={{ "--accent": CAST[a]?.accent } as React.CSSProperties}>{castName(a)}<span className="sr-only">{busy ? " is working" : " is ready"}</span></li>;
              })}
            </ul>
          )}
        </div>
      )}

      {beat?.kind === "line" && line && (
        <div className="room-speech" style={{ "--accent": CAST[line.speaker]?.accent } as React.CSSProperties}>
          <p className="room-name">
            <strong>{castName(line.speaker)}</strong>
            <span>{roleLabel(line.speaker)}</span>
            {beat.stance && <StanceNote stance={beat.stance.now} before={beat.stance.before} />}
          </p>
          <Subtitle text={line.text} said={finished ? Infinity : said} />
          <p className="sr-only" role="status">{castName(line.speaker)}: {line.text}</p>
        </div>
      )}
      {line?.source && (
        <aside className="room-source" key={key} aria-label="Source">
          <p>Source</p>
          <SourceLink source={line.source} />
          {line.source.title && <p>{line.source.title}</p>}
        </aside>
      )}
      {missing.length > 0 && beat?.kind === "line" && beat.index < 2 && (
        <p className="room-missing">{missing.map(castName).join(" and ")} could not answer this round.</p>
      )}

      {beat?.kind === "report" && view?.verdict && <Report view={view} onReplay={() => go(0)} onPoint={onPoint} still={still} />}

      {beat?.kind === "stopped" && (
        <div className="room-stopped">
          <p role="alert">{view?.error ?? "This debate stopped early."}</p>
          <button type="button" className="room-next" onClick={retry} disabled={retrying}>
            {retrying ? "Starting…" : view?.status === "paused" ? "Finish this debate" : "Try again"}
          </button>
          {retryError && <p role="alert">{retryError}</p>}
        </div>
      )}

      {at >= 0 && beat?.kind !== "report" && beat?.kind !== "stopped" && (
        <nav className="room-controls" aria-label="Story">
          <button type="button" onClick={() => go(at - 1)} disabled={at === 0}>Back</button>
          <button type="button" className="room-next" data-ready={finished} onClick={() => go(at + 1)} disabled={!hasNext}>{nextLabel(beats[at + 1], beat)}</button>
          {reportAt > at + 1 && <button type="button" onClick={() => go(reportAt)}><span className="max-md:hidden">Skip to the verdict</span><span className="md:hidden">Skip</span></button>}
        </nav>
      )}
      {reconnecting && <p className="room-reconnect" role="status">Reconnecting to the server…</p>}
    </main>
  );
}
