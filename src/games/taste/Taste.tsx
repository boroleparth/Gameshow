// Poor Taste played online: everyone sits round the same table on their own
// screen, with their own cards in hand. The host plays too, with a few extra
// buttons in the menu.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Ack, PlayerState } from "../../../shared/types";
import { MAX_SEATS, MIN_SEATS, POINTS_CHOICES, TASTE_NAME, TIME_CHOICES, type HandCard, type TasteHostAction, type TasteView } from "../../../shared/taste/types";
import { leave, tasteHost, tasteMove } from "../../net/phone";
import { closeRoom } from "../../net/host";
import { setMode } from "../../mode";
import { useAnyOrientation, useWakeLock } from "../../device";
import { CardBack, Person } from "./art";
import { layoutFor, seatsFor, type Layout } from "./layout";
import "./taste.css";

const LICENCE_URL = "https://creativecommons.org/licenses/by-nc-sa/4.0/";
const SOURCE_URL = "https://www.cardsagainsthumanity.com";

type Act = (p: Promise<Ack>) => Promise<boolean>;

export function TasteGame({ state, status }: { state: PlayerState; status?: string | null }) {
  const v = state.taste!;
  const host = !!v.you && v.you === v.hostId;
  useWakeLock(v.phase !== "lobby");
  useAnyOrientation();
  const { W, H, safe } = useScreen();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<null | "players" | "cards" | "settings">(null);
  const act: Act = async (p) => {
    setBusy(true);
    const r = await p;
    setBusy(false);
    setError(r.ok ? "" : r.error);
    return r.ok;
  };
  useEffect(() => { if (error) { const t = setTimeout(() => setError(""), 5000); return () => clearTimeout(t); } }, [error]);

  const judging = v.phase === "judge";
  const l = useMemo(() => ({ ...layoutFor(W, H, judging), safe }), [W, H, safe, judging]);
  // The host's lobby has the most buttons. On small screens the settings and the room buttons fold away.
  const tight = host && v.phase === "lobby" && (l.shape === "tall" ? H < 650 || W < 360 : l.shape === "short" && W - 2 * safe < 650);
  const judge = v.players.find((p) => p.id === v.judge);
  const left = useCountdown(v.msLeft, v);
  const goneLeft = useCountdown(v.judgeGoneMs, v);
  const shared = { v, l, host, act, busy };

  const sub = v.phase === "lobby" ? "Online room"
    : v.phase === "over" ? `Game over · ${v.round} ${v.round === 1 ? "round" : "rounds"}`
    : judging ? (v.judge === v.you ? (l.shape === "wide" ? `Round ${v.round} · You are judging` : "You judge") : l.shape === "wide" ? `Round ${v.round} · ${judge?.name ?? "Nobody"} is judging` : `${judge?.name ?? "Nobody"} judges`)
      + (l.shape === "wide" && v.slots.length > 8 ? ` · ${v.slots.filter(Boolean).length} of ${v.slots.length} open` : "")
    : v.phase === "choose" && left !== null ? (l.shape === "tall" ? clock(left) : `Round ${v.round} · ${clock(left)} left`)
    : `Round ${v.round}`;

  return (
    <div className={`pt ${l.shape} phase-${v.phase}`} style={{ "--u": `${l.u}px` } as CSSProperties}>
      <header className="pt-top">
        <span className="pt-brand">{TASTE_NAME}</span>
        {!tight && <span className={`pt-sub ${left !== null && left <= 10 ? "low" : ""}`}>{sub}</span>}
        <span className="grow" />
        {v.phase === "lobby" && !tight
          ? <>
              {host && v.players.length > 1 && <button className="pt-btn quiet" onClick={() => setDialog("players")}>Players</button>}
              <button className="pt-btn quiet" onClick={() => leaveRoom(host)}>{host ? "Close room" : "Leave"}</button>
            </>
          : <Menu {...shared} open={setDialog} />}
      </header>

      <Table {...shared} />
      {v.phase === "lobby" && <Lobby {...shared} tight={tight} open={setDialog} />}
      {v.phase === "choose" && <Choose key={v.round} {...shared} />}
      {judging && <Judging {...shared} judgeName={judge?.name ?? "The judge"} />}
      {(v.phase === "result" || v.phase === "over") && <Outcome {...shared} />}

      <div className="pt-notices" role="status">
        {status && <p>{status}</p>}
        {goneLeft !== null && judge && <p>{judge.name} lost connection. The round is skipped in {goneLeft} seconds unless they come back.</p>}
        {error && <p className="bad">{error}</p>}
      </div>
      {dialog === "players" && <Players {...shared} onClose={() => setDialog(null)} />}
      {dialog === "settings" && (
        <Dialog title="Game settings" onClose={() => setDialog(null)}>
          <Settings {...shared} />
        </Dialog>
      )}
      {dialog === "cards" && <AboutCards onClose={() => setDialog(null)} />}
    </div>
  );
}

interface Shared { v: TasteView; l: Layout & { safe: number }; host: boolean; act: Act; busy: boolean }

// ---------------------------------------------------------------- helpers
/** The screen's size, and how far a notch or rounded corner reaches in from the sides. */
function readScreen() {
  const probe = document.createElement("i");
  probe.style.cssText = "position:fixed;visibility:hidden;padding:0 var(--safe-r) 0 var(--safe-l)";
  document.body.append(probe);
  const s = getComputedStyle(probe);
  const safe = Math.max(parseFloat(s.paddingLeft) || 0, parseFloat(s.paddingRight) || 0);
  probe.remove();
  return { W: innerWidth, H: innerHeight, safe };
}
function useScreen() {
  const [s, set] = useState(readScreen);
  useEffect(() => {
    let later = 0;
    const on = () => { set(readScreen()); clearTimeout(later); later = window.setTimeout(() => set(readScreen()), 300); }; // iPhones settle the notch's side a moment after turning
    addEventListener("resize", on);
    return () => { removeEventListener("resize", on); clearTimeout(later); };
  }, []);
  return s;
}

/** Whole seconds left, counted on this device from when the message came in. */
function useCountdown(ms: number | null, since: unknown): number | null {
  const [now, setNow] = useState(() => performance.now());
  const start = useRef(now);
  useLayoutEffect(() => { start.current = performance.now(); setNow(start.current); }, [since]);
  useEffect(() => {
    if (ms === null) return;
    const t = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(t);
  }, [ms === null]);
  return ms === null ? null : Math.max(0, Math.ceil((ms - Math.max(0, now - start.current)) / 1000));
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const names = (xs: string[], max = 3) => {
  const show = xs.length > max ? [...xs.slice(0, max - 1), `${xs.length - max + 1} others`] : xs;
  return show.length < 2 ? show.join("") : `${show.slice(0, -1).join(", ")} and ${show[show.length - 1]}`;
};

function leaveRoom(host: boolean) {
  if (host) { if (!window.confirm("Close the room for everyone?")) return; closeRoom(); }
  else { if (!window.confirm("Leave the game? You can rejoin with the room code and the same name.")) return; leave(); }
  setMode("home");
}

/** Text size for a card: smaller as the text grows. */
const fit = (text: string, base: number, steps: [number, number][]) => base * (steps.find(([n]) => text.length <= n)?.[1] ?? steps[steps.length - 1][1]);

let pen: CanvasRenderingContext2D | null = null;
/** How wide a word is, in ems of the card font. */
function ems(word: string) {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return word.length * 0.6;
  pen.font = '600 100px Fredoka, "Trebuchet MS", system-ui, sans-serif';
  return pen.measureText(word).width / 100;
}
/** A card's words. One too long for the card is set smaller on its own, so it never splits. Browsers measure and
 *  draw text slightly differently, so a word that only just fits is held on one line too. */
function Words({ text, size, width }: { text: string; size: number; width: number }) {
  return <>{text.split(/(\s+)/).map((word, i) => {
    const parts = word.split(/(?<=-)/); // a hyphen is a fine place to break
    const widest = Math.max(...parts.map(ems)) * size;
    if (widest < width * 0.85) return word;
    return <span key={i} style={{ fontSize: `${Math.min(1, (width / widest) * 0.95)}em` }}>{parts.map((p, k) => <span key={k} className="pt-nowrap">{p}</span>)}</span>;
  })}</>;
}
/** Last resort for the longest texts: shrink until everything fits its box. */
function useShrink<T extends HTMLElement>(size: number, ...on: unknown[]) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let s = size;
    el.style.fontSize = `${s}px`;
    while (el.scrollHeight > el.clientHeight + 1 && s > 6) { s *= 0.94; el.style.fontSize = `${s}px`; }
  }, [size, ...on]);
  return ref;
}
const CARD_STEPS: [number, number][] = [[38, 1], [60, 0.9], [85, 0.8], [999, 0.7]];

// ---------------------------------------------------------------- the question
/** The question with answers dropped into its blanks. A blank with no answer yet stays a blank. */
function Question({ text, pick, answers, size, width }: { text: string; pick: number; answers: string[]; size: number; width: number }) {
  const whole = (s: string) => <Words text={s} size={size} width={width - 2 * 0.8 * size - 8 - 16} />; // less the card's padding and border, and the answer's own padding
  const out: ReactNode[] = [];
  const bare = (s: string) => s.replace(/\.$/, "");
  const parts = text.split("_");
  if (parts.length === 1) {
    out.push(text);
    if (answers.length) out.push(<span key="a" className="pt-under">{answers.map((a, i) => <span key={i}><mark>{whole(a)}</mark>{i < answers.length - 1 && " "}</span>)}</span>);
    else if (pick > 1) out.push(<span key="n" className="pt-under small">Pick {pick} cards.</span>);
    return <>{out}</>;
  }
  parts.forEach((part, i) => {
    let rest = part;
    if (i > 0) {
      const a = answers[i - 1];
      // Punctuation right after the blank stays with it, so it never wraps onto its own line.
      const stop = /^[.,!?:;"')]+(?=\s|$)/.exec(part)?.[0] ?? "";
      rest = part.slice(stop.length);
      if (a === undefined) out.push(<span key={`b${i}`} className="pt-nowrap"><span className="pt-blank" role="img" aria-label="blank" />{stop}</span>);
      else {
        const words = bare(a);
        out.push(<wbr key={`w${i}`} />, <mark key={`m${i}`}>{whole(words + (/[!?]$/.test(words) && stop.startsWith(".") ? stop.slice(1) : stop))}</mark>);
      }
    }
    if (rest) out.push(<span key={`t${i}`}>{rest}</span>);
  });
  return <>{out}</>;
}

/** The coral card standing on the table, facing you. */
function StandingQuestion({ l, text, pick, answers }: { l: Layout; text: string; pick: number; answers: string[] }) {
  const length = text.length + answers.join("").length;
  const size = length <= 75 ? 1 : length <= 115 ? 0.86 : length <= 165 ? 0.74 : 0.64;
  const long = length > 115;
  const [w, minH, bottom, font] = l.shape === "wide" ? [long ? 350 : 270, 230, 506, 27] : l.shape === "tall" ? [long ? 290 : 240, 200, 478, 23] : [long ? 380 : 300, 98, 208, 19];
  const px = Math.max(12.5, font * size * l.u);
  const drop = l.table.cy - (l.shape === "wide" ? 392 : l.shape === "tall" ? 318 : 206) * l.u;
  return (
    <div className="pt-stand" style={{ left: l.table.cx - (w * l.u) / 2, width: w * l.u, bottom: l.H - bottom * l.u - drop }}>
      <div className="pt-question" style={{ minHeight: minH * l.u, fontSize: px }}><Question text={text} pick={pick} answers={answers} size={px} width={w * l.u} /></div>
    </div>
  );
}

// ---------------------------------------------------------------- the table and the people round it
function Table({ v, l, act }: Shared) {
  const judging = v.phase === "judge";
  const me = v.players.findIndex((p) => p.id === v.you);
  // Everyone else, starting with whoever joined after you, left to right.
  const around = [...v.players.slice(me + 1), ...v.players.slice(0, Math.max(0, me))];
  const seats = useMemo(() => seatsFor(l, around.length, judging), [l, around.length, judging]);
  const { d, cx, cy, tilt, persp } = l.table;
  const disc = (drop: number): CSSProperties => ({ left: cx - d / 2, top: cy - d / 2 + drop, width: d, height: d, transform: `perspective(${persp}px) rotateX(${tilt}deg)` });
  const cardW = (l.shape === "wide" ? (around.length > 8 ? 78 : 96) : l.shape === "tall" ? (around.length > 8 ? 40 : 54) : around.length > 8 ? 46 : 62) * l.u;
  const lifted = (v.phase === "result" || v.phase === "over") && v.result?.winner;
  const down: { key: string; x: number; y: number; turn: number; mine?: boolean }[] = [];
  if (v.phase === "choose") {
    around.forEach((p, i) => p.played && down.push({ key: p.id, x: seats[i].cardX, y: seats[i].cardY, turn: seats[i].turn }));
    if (v.players[me]?.played) down.push({ key: "me", x: d * 0.2, y: d * 0.21, turn: -7, mine: true });
  } else if (lifted) {
    // The other answers, back face down in no particular place: a place would hint at whose they are.
    const n = Math.max(0, v.slots.length - 1);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, row = Math.floor(i / 2), rows = Math.ceil(n / 2);
      const a = rows > 1 ? -0.95 + (row / (rows - 1)) * 1.25 : -0.2;
      down.push({ key: `r${i}`, x: side * Math.cos(a) * d * 0.33, y: Math.sin(a) * d * 0.33, turn: side * (14 + ((i * 29) % 22)) });
    }
  }
  const pair = (v.question?.pick ?? 1) > 1;
  // How wide a name tag wants to be: the name, the score and the tag's own padding.
  const tall = l.shape === "tall"; // upright phones have the least room, so their tags are tighter
  const tagFont = (w: number) => Math.max(tall && l.W < 350 ? 10 : 11, w * 0.14);
  const tagWidth = (i: number) => ems(`${around[i].name}${around[i].score}`) * tagFont(seats[i].w) + (tall ? 17 : 27);
  const people = around.map((p, i) => {
    const s = seats[i];
    const won = !!lifted && v.result!.winner === p.id;
    const w = won ? s.w * (l.shape === "wide" ? 1.2 : l.shape === "tall" ? 1.35 : 1.1) : s.w;
    const x = won ? Math.min(l.W - w * 0.62, Math.max(w * 0.62, s.x)) : s.x; // room for their arms
    // A name tag stops short of the screen edge and of the tags level with it; a short name leaves its spare room to
    // the next one. Long names are cut; the score never is.
    let room = Math.min(2 * Math.min(x, l.W - x) - 6, around.length > 8 ? Math.max(won ? 80 : 52, w * 1.3) : l.W);
    for (const j of [i - 1, i + 1]) {
      if (!seats[j]?.named || Math.abs(seats[j].y - s.y) >= tagFont(w) * 1.3 + 8) continue;
      const gap = Math.abs(seats[j].x - s.x) - 3;
      room = Math.min(room, Math.max(gap, 2 * gap - tagWidth(j)));
    }
    return {
      p, s, won, w, room,
      isJudge: v.judge === p.id && v.phase !== "lobby" && v.phase !== "over",
      box: { left: x - w / 2, top: s.y - w * 1.333, width: w, height: w * 1.333, zIndex: Math.round(s.y / 10) + (won ? 5 : 0) } as CSSProperties,
    };
  });

  return (
    <>
      <ul className="pt-people" aria-label="Players">
        {people.map(({ p, s, won, isJudge, box }) => (
          <li key={p.id} className={`pt-person ${p.connected ? "" : "away"} ${won ? "won" : ""}`} style={box}>
            <Person index={v.players.indexOf(p)} look={s.look} cheer={won} />
            <span className="sr-only">{p.name}{v.phase !== "lobby" && `, ${p.score} points`}{isJudge && ", judge"}{!p.connected && ", away"}</span>
          </li>
        ))}
      </ul>
      <div className="pt-disc shadow" aria-hidden="true" style={disc(d * 0.041)} />
      <div className="pt-disc side" aria-hidden="true" style={disc(d * 0.0275)} />
      <div className="pt-disc felt" style={{ ...disc(0), "--rim": `${d * 0.028}px` } as CSSProperties}>
        <div className="pt-centre">
          {down.map((c) => (
            <span key={c.key} className={`pt-card down ${pair ? "pair" : ""} ${c.mine ? "mine" : ""} ${v.phase === "choose" ? "drops" : ""}`} aria-hidden="true"
              style={{ width: cardW, height: cardW * 1.4, left: c.x - cardW / 2, top: c.y - cardW * 0.7, rotate: `${c.turn}deg` }}><CardBack /></span>
          ))}
          {judging && l.shape === "wide" && <TableAnswers v={v} l={l} act={act} />}
        </div>
      </div>
      {/* Name tags go in front of the table edge, so it never covers a name or a score. */}
      <div className="pt-tags" aria-hidden="true">
        {people.map(({ p, s, won, isJudge, w, room, box }) => {
          const named = s.named || won;
          const fontSize = tagFont(w);
          return (
            <div key={p.id} className={`pt-person ${won ? "won" : ""} ${isJudge ? "judge" : ""}`} style={box}>
              {named && <span className="pt-name" style={{ fontSize, maxWidth: room }}><span>{p.name}</span>{v.phase !== "lobby" && <b>{p.score}</b>}</span>}
              {isJudge && <span className="pt-judge" style={{ fontSize }}>{s.named ? "Judge" : p.name}</span>}
              {!p.connected && named && <span className="pt-away">Away</span>}
            </div>
          );
        })}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- lobby
function Settings({ v, act }: Shared) {
  const set = (settings: Extract<TasteHostAction, { type: "settings" }>["settings"]) => act(tasteHost({ type: "settings", settings }));
  const { points, seconds } = v.settings;
  return (
    <>
      <fieldset className="pt-choice"><legend>Points to win</legend>
        {POINTS_CHOICES.map((p) => <button key={p} className={`pt-btn ${points === p ? "on" : "quiet"}`} aria-pressed={points === p} onClick={() => set({ points: p })}>{p}</button>)}
      </fieldset>
      <fieldset className="pt-choice"><legend>Time to answer</legend>
        {TIME_CHOICES.map((s) => <button key={String(s)} className={`pt-btn ${seconds === s ? "on" : "quiet"}`} aria-pressed={seconds === s} onClick={() => set({ seconds: s })}>{s === null ? "No limit" : `${s} sec`}</button>)}
      </fieldset>
    </>
  );
}

function Lobby({ tight, open, ...shared }: Shared & { tight: boolean; open: (d: "cards" | "settings") => void }) {
  const { v, l, host, act, busy } = shared;
  const openCards = () => open("cards");
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}${import.meta.env.BASE_URL}?room=${v.code}&game=taste`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copy this link:", link); }
  };
  const n = v.players.filter((p) => p.connected).length;
  const hostName = v.players.find((p) => p.id === v.hostId)?.name ?? "the host";
  const [w, h, top] = l.shape === "wide" ? [400, 236, 262] : l.shape === "tall" ? [270, 120, 246] : [250, 100, 84];
  const drop = l.table.cy - (l.shape === "wide" ? 392 : l.shape === "tall" ? 318 : 206) * l.u;
  const seconds = v.settings.seconds;
  // (the +9: on the tiniest screens name tags stop shrinking, so the code moves down to clear them)
  return (
    <>
      <div className="pt-stand lobby" style={{ left: l.table.cx - (w * l.u) / 2, width: w * l.u, top: top * l.u + drop + (l.u < 0.5 ? 9 : 0) }}>
        <div className="pt-question pt-code" style={{ height: h * l.u, fontSize: h * 0.44 * l.u }}>
          <span>Room code</span>
          <strong className="code-big" aria-label={`Room code ${v.code.split("").join(" ")}`}>{v.code}</strong>
        </div>
        <button className="pt-btn light" onClick={copy}>{copied ? "Link copied" : "Copy invite link"}</button>
      </div>
      <section className="pt-panel lobby">
        {host ? (
          <>
            {tight
              ? <button className="pt-btn quiet" onClick={() => open("settings")}>Settings: {v.settings.points} points, {seconds === null ? "no limit" : `${seconds} sec`}</button>
              : <Settings {...shared} />}
            <div className="pt-start">
              <button className="pt-btn go big" disabled={n < MIN_SEATS || busy} onClick={() => act(tasteHost({ type: "start" }))}>
                {n < MIN_SEATS ? `Waiting for ${MIN_SEATS - n} more` : `Start with ${n} players`}
              </button>
              {!tight && <p>Room for {MAX_SEATS} players. <button className="pt-link" onClick={openCards}>About the cards</button></p>}
            </div>
          </>
        ) : (
          <div>
            <h1>You're in</h1>
            <p>{hostName} starts the game. First to {v.settings.points} points wins, with {seconds === null ? "no time limit" : `${seconds} seconds`} to answer. <button className="pt-link" onClick={openCards}>About the cards</button></p>
          </div>
        )}
      </section>
    </>
  );
}

// ---------------------------------------------------------------- choosing an answer
function Choose({ v, l, act, busy }: Shared) {
  const [picked, setPicked] = useState<number[]>([]);
  const q = v.question!;
  const me = v.players.find((p) => p.id === v.you);
  const amJudge = v.you === v.judge;
  const canPlay = !!me?.inRound && !amJudge && !me.played;
  const chosen = picked.map((id) => v.hand.find((c) => c.id === id)).filter((c): c is HandCard => !!c);
  const answering = v.players.filter((p) => p.inRound && p.id !== v.judge);
  const waiting = answering.filter((p) => !p.played && p.connected);
  const landed = answering.filter((p) => p.played).length;
  const need = q.pick - chosen.length;

  const toggle = (id: number) => setPicked((now) => now.includes(id) ? now.filter((x) => x !== id) : q.pick === 1 ? [id] : now.length < q.pick ? [...now, id] : now);
  const stand = <StandingQuestion l={l} text={q.text} pick={q.pick} answers={canPlay ? chosen.map((c) => c.text) : []} />;

  if (amJudge || !me?.inRound) {
    return (
      <>
        {stand}
        <section className="pt-panel" aria-live="polite">
          <div>
            <h1>{amJudge ? "You're the judge" : "You're in from the next round"}</h1>
            <p>{landed} of {answering.length} answers {landed === 1 && answering.length === 1 ? "has" : "have"} landed.{waiting.length > 0 && ` ${names(waiting.map((p) => p.name))} ${waiting.length === 1 ? "is" : "are"} still choosing.`}</p>
          </div>
        </section>
      </>
    );
  }
  return (
    <>
      {stand}
      <span className="pt-you">You <b>{me.score}</b></span>
      <Hand l={l} hand={v.hand} picked={canPlay ? picked : []} pick={q.pick} disabled={!canPlay} onPick={toggle} />
      <div className="pt-act">
        {!canPlay
          ? <p className="pt-pill" role="status">{waiting.length ? <>{l.shape === "wide" && "Your answer is face down on the table. "}Waiting for {names(waiting.map((p) => p.name))}.</> : "All answers are in."}</p>
          : need > 0
          ? <p className="pt-pill">{chosen.length ? `Pick ${need} more` : q.pick === 1 ? "Pick a card" : `Pick ${q.pick} cards, in order`}</p>
          : <button className="pt-btn go" disabled={busy} onClick={() => act(tasteMove({ type: "play", cards: picked }))}>{q.pick === 1 ? "Drop it on the table" : "Drop them on the table"}</button>}
      </div>
    </>
  );
}

/** Your cards, fanned out. Upright phones swipe through them. */
function Hand({ l, hand, picked, pick, disabled, onPick }: { l: Shared["l"]; hand: HandCard[]; picked: number[]; pick: number; disabled: boolean; onPick: (id: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [swiped, setSwiped] = useState(false);
  const tall = l.shape === "tall";
  const n = hand.length;
  const [w, h, gap, font, up] = l.shape === "wide" ? [150, 216, 113, 17, 64] : tall ? [142, 200, 100, 18, 56] : [112, 160, 80, 13.5, 40];
  // The fan stays clear of a notch at either side.
  const step = tall ? gap : Math.min(gap * (10 / Math.max(n, 7)), 128, ((l.W - 2 * l.safe) / l.u - w) / Math.max(1, n - 1));
  const wide = tall ? ((n - 1) * step + w + 48) * l.u : l.W;
  const mid = tall ? scroll + l.W / 2 : l.W / 2;
  const base = (l.shape === "wide" ? 78 : tall ? 162 : 58) * l.u;
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (!tall) return;
    e.currentTarget.scrollTop = 0; // focus moving along the cards may only slide them sideways
    setScroll(e.currentTarget.scrollLeft);
    if (e.currentTarget.scrollLeft > 24) setSwiped(true);
  };
  return (
    <>
    {tall && !swiped && !disabled && wide > l.W + 24 && <span className="pt-swipe">Swipe for all {n}</span>}
    <div className={`pt-hand ${disabled ? "off" : ""}`} ref={box} style={{ height: (h + up + (tall ? 80 : 40)) * l.u }} onScroll={onScroll}>
      <div className="pt-hand-in" style={{ width: wide }}>
        {hand.map((c, i) => {
          const x = tall ? (24 + i * step + w / 2) * l.u : l.W / 2 + (i - (n - 1) / 2) * step * l.u;
          const from = (x - mid) / (step * l.u); // cards from the middle of the fan
          const order = picked.indexOf(c.id);
          const on = order >= 0;
          const turn = from * (tall ? 4 : 1.9) * (on ? 0.3 : 1);
          const dip = from * from * (tall ? 7 : l.shape === "wide" ? 2.1 : 1.1) - (on ? up : 0);
          const textW = (i === n - 1 ? w - 28 : step - (l.shape === "wide" ? 22 : tall ? 18 : 17)) * l.u;
          const size = Math.max(9.5, fit(c.text, font * l.u, CARD_STEPS));
          return (
            <button key={c.id} className={`pt-card hand ${on ? "on" : ""}`} aria-pressed={on} disabled={disabled} onClick={() => onPick(c.id)}
              style={{ width: w * l.u, height: h * l.u, left: x - (w * l.u) / 2, bottom: base - (h * l.u) / 2, transform: `translateY(${dip * l.u}px) rotate(${turn}deg)`, zIndex: 10 + i, fontSize: size }}>
              <span style={{ width: textW }}><Words text={c.text} size={size} width={textW} /></span>
              {on && pick > 1 && <b className="pt-order">{order + 1}</b>}
            </button>
          );
        })}
      </div>
    </div>
    </>
  );
}

// ---------------------------------------------------------------- judging
/** What a tap on an answer does for you: the judge opens or picks; everyone else can bring one up to read. */
function useAnswerTap(v: TasteView, act: Act, peek: (slot: number) => void) {
  const judge = v.you === v.judge;
  const allOpen = v.slots.every(Boolean);
  return (i: number) => {
    if (!judge) { if (v.slots[i]) peek(i); return; }
    if (!v.slots[i]) void act(tasteMove({ type: "open", slot: i }));
    else if (allOpen) void act(tasteMove({ type: "pick", slot: i }));
  };
}

function Answer({ v, i, style, onTap, reading }: { v: TasteView; i: number; style: CSSProperties & { fontSize: number; width: number; padding: number }; onTap: (i: number) => void; reading?: boolean }) {
  const s = v.slots[i];
  const ref = useShrink<HTMLButtonElement>(style.fontSize, s?.join(), style.width, style.height);
  const judge = v.you === v.judge;
  const label = s ? s.join(" / ") : `Face-down answer ${i + 1}`;
  return (
    <button ref={ref} className={`pt-card ${s ? "open" : "down"} ${(v.question?.pick ?? 1) > 1 ? "pair" : ""} ${v.picked === i ? "on" : ""} ${reading ? "reading" : ""}`}
      style={style} onClick={() => onTap(i)} disabled={!s && !judge} aria-pressed={judge && s ? v.picked === i : undefined} aria-label={judge && !s ? `Turn over answer ${i + 1}` : label}>
      {s ? <span className="pt-lines">{s.map((t, k) => <span key={k}><Words text={t} size={style.fontSize} width={style.width - 2 * style.padding - 7} /></span>)}</span> : <CardBack />}
    </button>
  );
}

const TILT = [-2, 1.5, -1, 2, -1.5, 1, -2];

/** Laptops: the question and the answers lie on the table itself. */
function TableAnswers({ v, l, act }: Pick<Shared, "v" | "l" | "act">) {
  const [peek, setPeek] = usePeek(v);
  const tap = useAnswerTap(v, act, setPeek);
  const n = v.slots.length;
  const u = l.u;
  const show = peek ?? v.focus;
  const answers = show === null ? [] : v.slots[show] ?? [];
  const q = v.question!;
  const [cols, w, h, gapX, gapY, top] = n <= 5 ? [5, 168, 228, 186, 0, -109] : n <= 12 ? [6, 144, 160, 158, 172, -176] : [7, 122, 126, 132, 136, -234];
  const rows: number[] = [];
  const count = Math.ceil(n / cols);
  for (let r = 0, left = n; r < count; r++) { const k = Math.ceil(left / (count - r)); rows.push(k); left -= k; }
  const long = q.text.length + answers.join("").length;
  const box = n <= 5 ? { w: 620, h: 200, y: -355, f: 33 } : n <= 12 ? { w: 680, h: 160, y: -372, f: 28 } : { w: 700, h: 128, y: -378, f: 27 };
  const size = box.f * (long <= 85 ? 1 : long <= 125 ? 0.82 : long <= 175 ? 0.7 : 0.6);
  const card = useShrink<HTMLDivElement>(size * u, q.text, answers.join());
  let at = 0;
  return (
    <>
      <div ref={card} className="pt-question flat" style={{ left: (-box.w / 2) * u, top: box.y * u, width: box.w * u, height: box.h * u, fontSize: size * u }}><div><Question text={q.text} pick={q.pick} answers={answers} size={size * u} width={box.w * u} /></div></div>
      {rows.flatMap((k, r) => Array.from({ length: k }, (_, c) => {
        const i = at++;
        const up = v.picked === i ? 18 : 0;
        const text = v.slots[i]?.join("  ") ?? "";
        return <Answer key={i} v={v} i={i} onTap={tap} reading={v.you !== v.judge && peek === i} style={{
          width: w * u, height: h * u, left: ((c - (k - 1) / 2) * gapX - w / 2) * u, top: (top + r * gapY - up) * u,
          rotate: `${TILT[i % TILT.length]}deg`, padding: (n > 12 ? 10 : 15) * u, fontSize: fit(text, (n <= 5 ? 22 : n <= 12 ? 19 : 17) * u, n <= 5 ? [[45, 1], [80, 0.86], [130, 0.74], [999, 0.6]] : [[32, 1], [55, 0.86], [85, 0.72], [130, 0.62], [999, 0.52]]),
        }} />;
      }))}
    </>
  );
}

/** Reading one answer on your own screen, until the judge turns over or picks another. */
function usePeek(v: TasteView) {
  const [peek, setPeek] = useState<{ slot: number; focus: number | null } | null>(null);
  const live = peek && peek.focus === v.focus ? peek.slot : null;
  return [live, (slot: number) => setPeek({ slot, focus: v.focus })] as const;
}

function Judging({ v, l, act, busy, judgeName }: Shared & { judgeName: string }) {
  const [peek, setPeek] = usePeek(v);
  const tap = useAnswerTap(v, act, setPeek);
  const judge = v.you === v.judge;
  const closed = v.slots.filter((s) => !s).length;
  const q = v.question!;
  const grid = useRef<HTMLDivElement>(null);
  const show = peek ?? v.focus;
  const answers = show === null ? [] : v.slots[show] ?? [];
  // Phones: keep the answer just opened in sight.
  useEffect(() => {
    if (v.focus === null) return;
    const box = grid.current, card = box?.children[v.focus] as HTMLElement | undefined;
    if (!box || !card) return;
    const top = card.offsetTop - box.offsetTop - 16, bottom = top + card.offsetHeight + 120;
    if (top < box.scrollTop || bottom > box.scrollTop + box.clientHeight) box.scrollTo({ top: top < box.scrollTop ? top : bottom - box.clientHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [v.focus]);

  const foot = judge
    ? closed
      ? <button className="pt-btn go big" disabled={busy} onClick={() => act(tasteMove({ type: "open" }))}>Turn over the next one</button>
      : v.picked === null
      ? <p className="pt-pill">Tap your favourite answer</p>
      : <button className="pt-btn go big" disabled={busy} onClick={() => act(tasteMove({ type: "confirm" }))}>Confirm this answer</button>
    : <p className="pt-say" role="status">{closed ? `${judgeName} is turning them over one by one. Nobody knows whose is whose.` : `${judgeName} is choosing a favourite.`}</p>;

  if (l.shape === "wide") return <div className="pt-foot">{foot}</div>;
  const length = q.text.length + answers.join("").length;
  const px = Math.max(13, (l.shape === "tall" ? 22 : 19) * l.u * (length <= 80 ? 1 : length <= 130 ? 0.84 : 0.7));
  const cardW = l.shape === "tall" ? (l.W - 48 - 20) / 3 : ((l.W - 56) * 0.66 - 40) / 5;
  return (
    <div className="pt-judging" style={{ top: (l.shape === "tall" ? 288 : 104) * l.u }}>
      <div className="pt-question flat" style={{ fontSize: px }}><div><Question text={q.text} pick={q.pick} answers={answers} size={px} width={l.shape === "tall" ? l.W - 28 : l.W * 0.3} /></div></div>
      <div className="pt-grid" ref={grid}>
        {v.slots.map((s, i) => <Answer key={i} v={v} i={i} onTap={tap} reading={!judge && peek === i} style={{ rotate: `${TILT[i % TILT.length] * 0.7}deg`, width: cardW, height: cardW * 1.38, padding: l.shape === "tall" ? 10 : 7, fontSize: Math.max(9.5, fit(s?.join("  ") ?? "", 16 * l.u, l.shape === "tall" ? [[34, 1], [60, 0.86], [90, 0.76], [150, 0.64], [999, 0.55]] : [[24, 0.95], [45, 0.82], [75, 0.7], [999, 0.6]])) }} />)}
      </div>
      <div className="pt-foot">{foot}</div>
    </div>
  );
}

// ---------------------------------------------------------------- after a round, and the end
function Outcome({ v, l, host, act, busy }: Shared) {
  const r = v.result!;
  const over = v.phase === "over";
  const mine = !!r.winner && r.winner === v.you;
  const name = (id: string | null) => v.players.find((p) => p.id === id)?.name ?? "Someone";
  const next = v.nextJudge;
  const canNext = host || next === v.you;
  const enough = v.players.filter((p) => p.connected).length >= MIN_SEATS;
  const nextLine = !next ? "" : next === v.you ? "You judge the next round." : `${name(next)} judges the next round.`;
  let title: string, text: string;
  if (over) {
    const me = v.players.find((p) => p.id === v.you);
    const top = v.players.find((p) => p.id === r.winner)?.score ?? v.settings.points;
    const place = me ? 1 + v.players.filter((p) => p.score > me.score).length : 0;
    title = mine ? "You have the worst taste" : `${name(r.winner)} has the worst taste`;
    text = mine ? `You win with ${top} points.` : `${top} points. You came ${ordinal(place)} with ${me?.score ?? 0}.`;
  } else if (r.winner) {
    title = mine ? "You win the round" : `${name(r.winner)} wins the round`;
    text = l.shape === "wide" ? `${nextLine} The other answers go back face down, with no names.` : nextLine;
  } else {
    title = "No point this round";
    text = `${r.reason ?? ""} ${nextLine}`.trim();
  }
  if (!over && !enough) text += ` You need ${MIN_SEATS} players at the table to go on.`;
  return (
    <>
      {v.question && <StandingQuestion l={l} text={v.question.text} pick={v.question.pick} answers={r.cards} />}
      <section className="pt-panel" aria-live="polite">
        <div><h1 className={title.length > 24 ? "long" : ""}>{title}</h1><p>{text}</p></div>
        <div className="pt-panel-acts">
          {over
            ? host
              ? <><button className="pt-btn quiet" disabled={busy} onClick={() => act(tasteHost({ type: "lobby" }))}>Back to lobby</button><button className="pt-btn go" disabled={busy} onClick={() => act(tasteHost({ type: "again" }))}>Play again</button></>
              : <p className="pt-wait">{name(v.hostId)} can start another game.</p>
            : canNext
            ? <button className="pt-btn go" disabled={busy || !enough} onClick={() => act(tasteMove({ type: "next" }))}>Next round</button>
            : <p className="pt-wait">{name(next)} starts the next round.</p>}
        </div>
      </section>
    </>
  );
}
const ordinal = (n: number) => ["", "first", "second", "third", "fourth", "fifth"][n] ?? `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;

// ---------------------------------------------------------------- menu and dialogs
function Menu({ v, host, act, open }: Shared & { open: (d: "players" | "cards") => void }) {
  const [on, setOn] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!on) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOn(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOn(false); box.current?.querySelector("button")?.focus(); } };
    addEventListener("pointerdown", away);
    addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", esc); };
  }, [on]);
  const item = (text: string, run: () => void) => <button onClick={() => { setOn(false); run(); }}>{text}</button>;
  return (
    <div className="pt-menu" ref={box}>
      <button className="pt-btn quiet" aria-expanded={on} onClick={() => setOn(!on)}>Menu</button>
      {on && (
        <div className="pt-menu-list">
          {item(v.phase === "lobby" ? "Players" : "Players and scores", () => open("players"))}
          {item("About the cards", () => open("cards"))}
          {host && (v.phase === "choose" || v.phase === "judge") && item("Skip this round", () => { if (window.confirm("Skip this round? Nobody gets a point and the answers go back to their owners.")) void act(tasteHost({ type: "skipRound" })); })}
          {item(host ? "Close room" : "Leave game", () => leaveRoom(host))}
        </div>
      )}
    </div>
  );
}

function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="pt-dialog" aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <div className="pt-dialog-in">
        <header><h2>{title}</h2><button className="pt-btn quiet" onClick={() => ref.current?.close()}>Close</button></header>
        {children}
      </div>
    </dialog>
  );
}

function Players({ v, host, act, busy, onClose }: Shared & { onClose: () => void }) {
  const lobby = v.phase === "lobby";
  const list = lobby ? v.players : [...v.players].sort((a, b) => b.score - a.score);
  return (
    <Dialog title={lobby ? "Players" : "Players and scores"} onClose={onClose}>
      <ul className="pt-list">
        {list.map((p) => (
          <li key={p.id} className={p.connected ? "" : "away"}>
            <span className="pt-head"><Person index={v.players.indexOf(p)} /></span>
            <span className="pt-who">{p.name}{p.id === v.you && " (you)"}
              <small>{[!p.connected && "Away", p.id === v.hostId && "Host", !lobby && v.phase !== "over" && p.id === v.judge && "Judge", v.phase === "choose" && p.played && "Answer is in"].filter(Boolean).join(" · ")}</small>
            </span>
            {host && p.id !== v.hostId && (lobby || !p.connected
              ? <button className="pt-btn quiet" disabled={busy} onClick={() => act(tasteHost({ type: "remove", playerId: p.id }))} aria-label={`Remove ${p.name}`}>Remove</button>
              : <button className="pt-btn quiet" disabled={busy} onClick={() => act(tasteHost({ type: "release", playerId: p.id }))} aria-label={`Free ${p.name}'s seat`}>Free seat</button>)}
            {!lobby && <b>{p.score}</b>}
          </li>
        ))}
      </ul>
      {host && !lobby && <p className="pt-note">If someone's phone froze, free their seat. They can come back on any device with the room code and the same name, and keep their cards and points.</p>}
    </Dialog>
  );
}

/** The credit the cards' licence asks for. Keep it reachable from the lobby and the menu. */
function AboutCards({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="About the cards" onClose={onClose}>
      <p>Card text by <a href={SOURCE_URL} target="_blank" rel="noreferrer">Cards Against Humanity LLC</a>, used under <a href={LICENCE_URL} target="_blank" rel="noreferrer">CC BY-NC-SA 4.0</a>.</p>
      <p>Changed for this game: several country decks were combined, repeats and local rewordings merged, typos fixed and some cards left out. This deck is shared under the same licence.</p>
      <p>This game is free, has no ads, and is not made or endorsed by Cards Against Humanity. The cards are meant for adults.</p>
    </Dialog>
  );
}
