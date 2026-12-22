// Glint played online: everyone sees the whole table on their own screen and
// plays on their turn. The host plays too, with a few extra buttons.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PlayerState } from "../../../shared/types";
import type { BuyEvent, GlintView, SeatView } from "../../../shared/glint/types";
import { COLOURS, GEMS, type Card, type Colour, type Gem, type Patron, type Tier } from "../../../shared/glint/cards";
import { glintHost, glintMove, leave } from "../../net/phone";
import { closeRoom } from "../../net/host";
import { setMode } from "../../mode";
import { useWakeLock } from "../../device";
import { Avatar } from "../../components/Avatar";
import { Copy } from "../../components/Icons";
import { CardBack, CardFace, GEM_NAME, GemIcon, NUMERAL, PatronTile, Stall, TIER_NAME, TONE, cardLabel } from "./art";
import "@fontsource/cinzel/600.css";
import "@fontsource/cinzel/700.css";
import "./glint.css";
import { isMuted, setMuted, sfx } from "./sound";
import type { Move } from "../../../shared/glint/game";
import type { GlintHostAction } from "../../../shared/glint/types";

/** How the table talks to the game: over the network, or (one-screen mode) to a game on this device. */
export interface GlintApi { move(m: Move): Promise<Ack>; host(a: GlintHostAction): Promise<Ack>; quit?: () => void }
const NET: GlintApi = { move: glintMove, host: glintHost };
let api: GlintApi = NET;
export function setGlintApi(a: GlintApi | null) { api = a ?? NET; }
/** One-screen mode: everyone shares this device, and the tray belongs to whoever is playing. */
const isLocal = () => !!api.quit;

const TIERS: Tier[] = [3, 2, 1];
const MAX_GEMS = 10;
type Ack = { ok: boolean; error?: string };

/** What paying for a card would take from a seat, or null if it can't. */
function payFor(me: SeatView, card: Card): Record<Gem, number> | null {
  const pay = { ruby: 0, jade: 0, sapphire: 0, amber: 0, amethyst: 0, moon: 0 };
  let short = 0;
  for (const c of COLOURS) {
    const need = Math.max(0, (card.cost[c] ?? 0) - me.bonus[c]);
    pay[c] = Math.min(need, me.gems[c]);
    short += need - pay[c];
  }
  if (short > me.gems.moon) return null;
  pay.moon = short;
  return pay;
}
const sum = (p: Record<Gem, number>) => GEMS.reduce((n, g) => n + p[g], 0);
const gemWords = (p: Partial<Record<Gem, number>>) => GEMS.filter((g) => p[g]).map((g) => `${p[g]} ${GEM_NAME[g].toLowerCase()}`).join(", ");

const WORD_GEM: Record<string, Gem> = { ruby: "ruby", jade: "jade", sapphire: "sapphire", amber: "amber", amethyst: "amethyst", moonstone: "moon", moonstones: "moon" };
/** A log line with each gem word drawn as its icon. */
function LogText({ text }: { text: string }) {
  return <>{text.split(/\b(ruby|jade|sapphire|amber|amethyst|moonstones?)\b/).map((w, i) => (i % 2 ? <GemIcon key={i} g={WORD_GEM[w]} size="1.25em" label={w} /> : w))}</>;
}

/** Gems as icons with counts, e.g. ♦2 ●1. Screen readers get the words. */
function Gems({ p, tone }: { p: Partial<Record<Gem, number>>; tone?: "good" | "bad" }) {
  const gs = GEMS.filter((g) => p[g]);
  return (
    <span className={`gl-gems ${tone ?? ""}`} role="img" aria-label={gemWords(p)}>
      {gs.map((g) => <span key={g} className="gl-gem-n"><GemIcon g={g} size="1.5em" /><b>{p[g]}</b></span>)}
    </span>
  );
}

function useCompact() {
  const q = "(max-height: 560px), (max-width: 900px)";
  const [on, setOn] = useState(() => matchMedia(q).matches);
  useEffect(() => { const m = matchMedia(q); const f = () => setOn(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return on;
}

/**
 * One colour of a player's wealth: gems in hand, then the stall square, then the
 * total underneath (what they can spend on that colour).
 */
function Tally({ who, g, hand, stall, big }: { who: string; g: Gem; hand: number; stall: number; big?: boolean }) {
  const total = hand + stall;
  return (
    <span className={`gl-tally ${big ? "big" : ""} ${total ? "" : "dim"}`} aria-label={`${GEM_NAME[g]}: ${hand} in hand${g === "moon" ? "" : `, ${stall} from stalls, ${total} in all`}`}>
      <span className="gl-tally-top">
        <span className="gl-tally-hand" data-hand={`${who}-${g}`}><GemIcon g={g} size={big ? "1.7em" : "1.25em"} /><b>{hand}</b></span>
        {g === "moon" ? <span className="gl-tally-nostall" /> : <span className="gl-tally-stall" data-stall={`${who}-${g}`}><Stall c={g} n={stall} dim={!stall} /></span>}
      </span>
      <span className="gl-tally-sum" style={{ color: TONE[g].light }}>{g === "moon" ? "wild" : `= ${total}`}</span>
    </span>
  );
}
const Tallies = ({ p, big }: { p: SeatView; big?: boolean }) => (
  <span className="gl-tallies">{GEMS.map((g) => <Tally key={g} who={p.id} g={g} hand={p.gems[g]} stall={g === "moon" ? 0 : p.bonus[g]} big={big} />)}</span>
);

// ---------------------------------------------------------------- flying cards and gems
type Fly = { id: number; from: DOMRect; to: DOMRect; delay: number; card?: Card; gem?: Gem; patron?: Patron };
let flyId = 0;

/** The on-screen box of the first visible match, looking in your own panel first. */
function rectOf(...sels: string[]): DOMRect | null {
  for (const sel of sels) {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return r;
    }
  }
  return null;
}
const centred = (r: DOMRect, w: number, h: number) => new DOMRect(r.left + r.width / 2 - w / 2, r.top + r.height / 2 - h / 2, w, h);

function buyFlights(b: BuyEvent, mine: boolean): Fly[] {
  const tabPlayers = ".gl-drawer-btn", tabBank = ".gl-bank";
  const own = mine ? ".gl-mine " : ".gl-players ";
  const from = b.from === "market"
    ? rectOf(`[data-slot="${b.tier}-${b.slot}"]`)
    : rectOf(`${own}[data-held="${b.who}"] .gl-card`, `${own}[data-held="${b.who}"]`, `[data-held="${b.who}"]`, `[data-seat="${b.who}"]`, tabPlayers);
  const to = rectOf(`${own}[data-stall="${b.who}-${b.card.bonus}"]`, `[data-stall="${b.who}-${b.card.bonus}"]`, tabPlayers);
  const out: Fly[] = [];
  if (from && to) out.push({ id: ++flyId, from, to, delay: 0, card: b.card });
  let i = 0;
  for (const g of GEMS) {
    const src = rectOf(`${own}[data-hand="${b.who}-${g}"]`, `[data-hand="${b.who}-${g}"]`, tabPlayers);
    const dst = rectOf(`[data-bank="${g}"]`, tabBank);
    for (let k = 0; k < Math.min(b.pay[g], 4) && src && dst; k++, i++) {
      out.push({ id: ++flyId, from: centred(src, 30, 30), to: centred(dst, 30, 30), delay: 120 + i * 70, gem: g });
    }
  }
  return out;
}

function Flyer({ f, done }: { f: Fly; done: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const dx = f.to.left + f.to.width / 2 - (f.from.left + f.from.width / 2);
    const dy = f.to.top + f.to.height / 2 - (f.from.top + f.from.height / 2);
    const big = f.card || f.patron;
    const s = big ? Math.max(0.15, Math.min(f.to.width / f.from.width, f.to.height / f.from.height)) : 1;
    const lift = big ? -Math.min(80, Math.abs(dy) * 0.3 + 30) : -40;
    const a = el.animate([
      { transform: "translate(0, 0) scale(1) rotate(0)", opacity: 1 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 + lift}px) scale(${big ? 1.08 : 1.15}) rotate(${big ? -6 : 0}deg)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) scale(${s}) rotate(0)`, opacity: big ? 0.4 : 0.2 },
    ], { duration: f.patron ? 900 : f.card ? 720 : 560, delay: f.delay, easing: "cubic-bezier(.45,0,.25,1)", fill: "both" });
    a.onfinish = done;
    a.oncancel = done;
    return () => a.cancel();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const box = { left: f.from.left, top: f.from.top, width: f.from.width, height: f.from.height };
  if (f.patron) return <div ref={ref} className="gl-fly gl-fly-patron" style={box} aria-hidden="true"><PatronTile p={f.patron} /></div>;
  return f.card
    ? <div ref={ref} className="gl-fly gl-card" style={{ ...box, ["--cw" as string]: `${f.from.width}px` }} aria-hidden="true"><CardFace card={f.card} /></div>
    : <div ref={ref} className="gl-fly" style={box} aria-hidden="true"><GemIcon g={f.gem!} size="100%" /></div>;
}

type Picked = { card: Card; from: "market" | "mine" | "other" } | { tier: Tier } | null;

export function GlintGame({ state, status }: { state: PlayerState; status?: string | null }) {
  const v = state.glint!;
  const host = !!v.you && v.you === v.hostId;
  useWakeLock(v.phase === "play");
  if (v.phase === "lobby") return <Lobby v={v} host={host} status={status} />;
  return <Table v={v} host={host} status={status} />;
}

// ---------------------------------------------------------------- shared bits
function useAct() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const act = async (p: Promise<Ack>) => {
    setBusy(true);
    const r = await p;
    setBusy(false);
    setError(r.ok ? "" : r.error ?? "Something went wrong.");
    if (!r.ok) sfx("deny");
    return r.ok;
  };
  return { act, error, busy, clear: () => setError("") };
}

const seatIndex = (v: GlintView, id: string) => Math.max(0, [...v.players].sort((a, b) => a.id.localeCompare(b.id)).findIndex((p) => p.id === id));

function leaveRoom(host: boolean) {
  if (api.quit) { if (window.confirm("Quit this game? You can start a new one from the game page.")) api.quit(); return; }
  if (host) { if (!window.confirm("Close the room for everyone?")) return; closeRoom(); }
  else { if (!window.confirm("Leave the game? You can rejoin with the room code and the same name.")) return; leave(); }
  setMode("home");
}

/** Game settings before a game starts. Expansions will be switched on here once there are some. */
export function GlintSettings() {
  return (
    <details className="gl-settings">
      <summary>Game settings</summary>
      <div className="gl-settings-body">
        <span className="tag">Expansions</span>
        <p className="muted small">None yet. New expansions will show up here, to switch on before a game.</p>
      </div>
    </details>
  );
}

// ---------------------------------------------------------------- lobby
function Lobby({ v, host, status }: { v: GlintView; host: boolean; status?: string | null }) {
  const { act, error } = useAct();
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}${import.meta.env.BASE_URL}?room=${v.code}&game=glint`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copy this link:", link); }
  };
  const n = v.players.length;
  const each = n <= 2 ? 4 : n === 3 ? 5 : 7;
  return (
    <div className="og phase-lobby gl-lobby">
      <header className="og-top">
        <span className="og-brand gl-brand">Glint</span>
        <span className="og-sub">Online{host ? "" : ` · ${v.code}`}</span>
        <span className="grow" />
        {host ? <span className="tag">You're the host</span> : <button className="btn sm ghost" onClick={() => leaveRoom(false)}>Leave</button>}
      </header>
      {status && <p className="og-status" role="status">{status}</p>}
      <main className="og-lobby">
        {host ? (
          <section className="block code-card">
            <span className="tag dark">Room code</span>
            <span className="code-big" aria-label={`Room code ${v.code.split("").join(" ")}`}>{v.code}</span>
            <span className="code-help">Friends pick Glint and type this, or open your link.</span>
            <button className="btn primary sm" onClick={copy}><Copy size={18} /> {copied ? "Link copied" : "Copy invite link"}</button>
          </section>
        ) : (
          <section className="stack-sm">
            <h1 className="gl-wait-title">You're in</h1>
            <p className="muted">Waiting for {v.players.find((p) => p.id === v.hostId)?.name ?? "the host"} to start the game.</p>
          </section>
        )}
        <section className="stack-sm">
          <div className="row between"><span className="tag">Seats</span><span className="muted small">{n} of 4 · start with 2 or more</span></div>
          <ul className="gl-seats" aria-label="Players">
            {v.players.map((p) => (
              <li key={p.id} className={`${p.id === v.you ? "me" : ""} ${p.connected ? "" : "away"}`}>
                <Avatar name={p.name} index={seatIndex(v, p.id)} size={44} />
                <span className="gl-seat-name">{p.name}{p.id === v.you ? " (you)" : ""}<small>{p.id === v.hostId ? "Host" : p.connected ? "Ready" : "Away"}</small></span>
                {host && p.id !== v.hostId && <button className="btn sm ghost" onClick={() => act(api.host({ type: "remove", playerId: p.id }))} aria-label={`Remove ${p.name}`}>Remove</button>}
              </li>
            ))}
            {Array.from({ length: Math.max(0, 4 - n) }, (_, i) => <li key={`open${i}`} className="open"><span className="gl-seat-name">Open seat<small>Waiting for a friend to join</small></span></li>)}
          </ul>
          <p className="muted small">Win at 15 fame. The bank gets {each} of each gem for {Math.max(2, n)} players, plus 5 moonstones. Turn order is shuffled when the game starts.</p>
          {host && <GlintSettings />}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </main>
      {host && (
        <footer className="og-foot">
          <button className="btn ghost sm" onClick={() => leaveRoom(true)}>Close room</button>
          <button className="btn primary grow" disabled={n < 2} onClick={() => act(api.host({ type: "start" }))}>{n < 2 ? "Waiting for a second player" : `Start game · ${n} players`}</button>
        </footer>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the table
function Table({ v, host, status }: { v: GlintView; host: boolean; status?: string | null }) {
  const compact = useCompact();
  const { act, error, busy, clear } = useAct();
  const me = v.players.find((p) => p.id === v.you);
  const myTurn = !!me && v.turn === me.id && v.phase === "play";
  const free = myTurn && !v.pending;
  const current = v.players.find((p) => p.id === v.turn);
  const [sel, setSel] = useState<Colour[]>([]);
  const [picked, setPicked] = useState<Picked>(null);
  const [showResults, setShowResults] = useState(true);
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [flies, setFlies] = useState<Fly[]>([]);
  // Patrons: remember where each tile sat, so a visiting patron can fly from there to its new player.
  const patronRects = useRef(new Map<string, DOMRect>());
  const patronOwner = useRef(new Map(v.players.flatMap((p) => p.patrons.map((x) => [x.id, p.id] as [string, string]))));
  useLayoutEffect(() => {
    const owners = new Map(v.players.flatMap((p) => p.patrons.map((x) => [x.id, p.id] as [string, string])));
    const add: Fly[] = [];
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const [id, who] of owners) {
        if (patronOwner.current.has(id)) continue;
        const pat = v.players.find((p) => p.id === who)!.patrons.find((x) => x.id === id)!;
        const from = patronRects.current.get(id) ?? rectOf(".gl-drawer-btn");
        const to = rectOf(`[data-seat="${who}"] .gl-patron-chip`, `[data-seat="${who}"]`, ".gl-drawer-btn");
        if (from && to) add.push({ id: ++flyId, from, to, delay: v.lastBuy?.who === who ? 600 : 0, patron: pat });
      }
    }
    patronOwner.current = owners;
    if (add.length) setFlies((f) => [...f, ...add]);
    patronRects.current = new Map();
    document.querySelectorAll<HTMLElement>("[data-patron]").forEach((el) => { const r = el.getBoundingClientRect(); if (r.width) patronRects.current.set(el.dataset.patron!, r); });
  });
  // A quick "Your turn" prompt whenever the turn comes round to you.
  const [prompt, setPrompt] = useState(0);
  const lastTurn = useRef<string | null>(null);
  useEffect(() => {
    const now = v.phase === "play" ? v.turn : null;
    if (now && now === v.you && lastTurn.current !== now) setPrompt((n) => n + 1);
    lastTurn.current = now;
  }, [v.turn, v.phase, v.you]);
  useEffect(() => { if (!prompt) return; sfx("turn"); const t = setTimeout(() => setPrompt(0), 1600); return () => clearTimeout(t); }, [prompt]);

  // ---- sounds for what happens at the table (other players' moves play softer)
  const [muted, setMute] = useState(isMuted);
  const level = (who: string | null) => (who && who === v.you ? 1 : 0.5);
  const seenLog = useRef(v.log[v.log.length - 1]?.n ?? 0);
  useEffect(() => {
    const fresh = v.log.filter((l) => l.n > seenLog.current);
    if (!fresh.length) return;
    seenLog.current = fresh[fresh.length - 1].n;
    const bought = fresh.some((l) => / opened a /.test(l.text));
    for (const l of fresh) {
      const took = /took (.+)\.$/.exec(l.text);
      if (took) sfx("take", { level: level(l.who), arg: (took[1].match(/ruby|jade|sapphire|amber|amethyst/g) ?? []) as Gem[] });
      else if (/ held /.test(l.text)) sfx("hold", { level: level(l.who) });
      else if (/ visits /.test(l.text)) sfx("patron", { level: 1, delay: bought ? 0.75 : 0.1 });
    }
  }, [v.log]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const b = v.lastBuy;
    if (!b || b.seq <= seenBuySound.current) return;
    seenBuySound.current = b.seq;
    sfx("buy", { level: level(b.who) });
    sfx("pay", { level: level(b.who), delay: 0.15, arg: GEMS.flatMap((g) => Array<Gem>(b.pay[g]).fill(g)) });
  }, [v.lastBuy?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  const seenBuySound = useRef(v.lastBuy?.seq ?? 0);
  const marketIds = useRef(new Set(TIERS.flatMap((t) => v.market[t].map((c) => c?.id ?? ""))));
  useEffect(() => {
    const now = TIERS.flatMap((t) => v.market[t].map((c) => c?.id ?? ""));
    if (now.some((id) => id && !marketIds.current.has(id))) sfx("flip", { level: 0.7, delay: 0.4 });
    marketIds.current = new Set(now);
  }, [v.market]);
  const wasLast = useRef(v.lastRound);
  useEffect(() => { if (v.lastRound && !wasLast.current && v.phase === "play") sfx("last", { delay: 0.3 }); wasLast.current = v.lastRound; }, [v.lastRound, v.phase]);
  const wasOver = useRef(v.phase === "over");
  useEffect(() => { if (v.phase === "over" && !wasOver.current) sfx("win", { delay: 0.2 }); wasOver.current = v.phase === "over"; }, [v.phase]);
  const toggleSound = () => { setMuted(!muted); setMute(!muted); if (muted) setTimeout(() => sfx("turn"), 50); };
  const seenBuy = useRef(v.lastBuy?.seq ?? 0);

  // Someone opened a stall: fly the card to their stalls and the gems they paid back to the bank.
  useLayoutEffect(() => {
    const b = v.lastBuy;
    if (!b || b.seq <= seenBuy.current) return;
    seenBuy.current = b.seq;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const add = buyFlights(b, b.who === v.you);
    if (add.length) setFlies((f) => [...f, ...add]);
  }, [v.lastBuy?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setSel([]); setPicked(null); clear(); }, [v.turn, v.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = COLOURS.filter((c) => v.bank[c] > 0).length;
  const validTake = (sel.length === 2 && sel[0] === sel[1] && v.bank[sel[0]] >= 4) || (new Set(sel).size === sel.length && sel.length > 0 && sel.length === Math.min(3, open));
  const tapGem = (g: Gem) => {
    if (!free || g === "moon" || v.bank[g] < 1) return;
    const c = g as Colour;
    setSel((s) => {
      if (s.length === 1 && s[0] === c) return v.bank[c] >= 4 ? [c, c] : [];
      if (s.length === 2 && s[0] === s[1]) return s[0] === c ? [c] : [c];
      if (s.includes(c)) return s.filter((x) => x !== c);
      return s.length < 3 ? [...s, c] : s;
    });
  };
  const take = async () => { if (await act(api.move({ type: "take", gems: sel }))) setSel([]); };

  const banner = v.phase === "over" ? null
    : myTurn ? (v.pending?.kind === "discard" ? `Give back ${v.pending.n} gem${v.pending.n > 1 ? "s" : ""}` : v.pending?.kind === "patron" ? "Pick who visits you" : isLocal() ? `${me!.name}'s turn` : "Your turn")
    : current ? `${current.name}'s turn` : "";
  const last = v.log[v.log.length - 1];

  const takeHint = !free ? null : sel.length === 0 ? (compact ? "Pick 3 gems, or a card." : "Tap 3 different gems in the bank, or one twice for 2 of a kind (needs 4+). Or tap a card.")
    : <>Taking <Gems p={Object.fromEntries(sel.map((g) => [g, sel.filter((x) => x === g).length]))} /></>;

  const bank = (
    <div className="gl-bank" aria-label="Gem bank">
      {GEMS.map((g) => {
        const n = v.bank[g];
        const on = sel.filter((x) => x === g).length;
        return (
          <button key={g} data-bank={g} className={`gl-bank-gem ${on ? "on" : ""}`} disabled={!free || g === "moon" || n < 1} onClick={() => tapGem(g)}
            aria-pressed={g === "moon" ? undefined : on > 0} aria-label={`${GEM_NAME[g]}, ${n} left${on ? `, ${on} picked` : ""}`}>
            <GemIcon g={g} loose size="2.6em" />
            <span className="gl-bank-n">{n}</span>
            {on > 0 && <span className="gl-pick">{on > 1 ? "×2" : "✓"}</span>}
          </button>
        );
      })}
    </div>
  );

  const patrons = <div className="gl-patrons" aria-label="Patrons">{v.patrons.map((p) => <span key={p.id} data-patron={p.id} className="gl-patron-slot"><PatronTile p={p} small={compact} /></span>)}</div>;

  const market = (
    <div className="gl-market" aria-label="Market">
      {TIERS.map((t) => (
        <div className="gl-row" key={t}>
          <button className="gl-card deck" onClick={() => setPicked({ tier: t })} disabled={!v.decks[t]} aria-label={`${TIER_NAME[t]} deck, ${v.decks[t]} left${free ? ". Hold one face down" : ""}`}>
            <CardBack tier={t} count={v.decks[t]} />
          </button>
          {v.market[t].map((c, i) => c
            ? <button key={c.id} data-slot={`${t}-${i}`} className={`gl-card gl-flip-in ${me && payFor(me, c) ? "can" : ""}`} onClick={() => setPicked({ card: c, from: "market" })} aria-label={cardLabel(c)}><CardFace card={c} /></button>
            : <span key={`e${i}`} data-slot={`${t}-${i}`} className="gl-card empty" />)}
        </div>
      ))}
    </div>
  );

  const players = (
    <div className="gl-players" aria-label="Players">
      {v.players.map((p, i) => (
        <PlayerPanel key={p.id} p={p} v={v} first={i === 0} onCard={(c) => setPicked({ card: c, from: p.id === v.you ? "mine" : "other" })} />
      ))}
    </div>
  );

  const mine = me && (
    <section className="gl-mine" aria-label="Your gems and stalls">
      <div className="gl-mine-block">
        <span className="tag">{isLocal() ? `${me.name}'s` : "Your"} gems · {sum(me.gems)} of {MAX_GEMS} in hand · <span className="gl-stall-key" /> stalls · = total</span>
        <Tallies p={me} big={!compact} />
      </div>
      {me.patrons.length > 0 && (
        <div className="gl-mine-block">
          <span className="tag">Patrons · {me.patrons.length * 3} fame</span>
          <div className="gl-mine-patrons"><PatronBadges ps={me.patrons} /></div>
        </div>
      )}
      <div className="gl-mine-block">
        <span className="tag">Holding · {me.held.length} of 3</span>
        <div className="gl-mine-held" data-held={me.id}>
          {me.held.map((c, i) => "hidden" in c ? <span key={i} className="gl-card mini"><CardBack tier={c.tier} /></span>
            : <button key={c.id} className={`gl-card mini ${payFor(me, c) ? "can" : ""}`} onClick={() => setPicked({ card: c, from: "mine" })} aria-label={`Held: ${cardLabel(c)}`}><CardFace card={c} /></button>)}
          {Array.from({ length: 3 - me.held.length }, (_, i) => <span key={`h${i}`} className="gl-card mini slot" />)}
        </div>
      </div>
      <div className="gl-act">
        {v.phase === "over" ? <button className="btn gl-btn" onClick={() => setShowResults(true)}>See the results</button>
          : free ? (
            <>
              <span className="gl-act-hint">{takeHint}</span>
              <span className="row">
                <button className="btn gl-btn grow" disabled={!validTake || busy} onClick={take}>Take gems</button>
                {sel.length > 0 && <button className="btn ghost sm" onClick={() => setSel([])}>Clear</button>}
                {v.canPass && <button className="btn ghost sm" onClick={() => act(api.move({ type: "pass" }))}>Pass</button>}
              </span>
            </>
          ) : myTurn ? <span className="gl-act-hint">Finish your choice above.</span>
          : <span className="gl-act-hint">{current ? `${current.name} is playing${v.waitingOn ? " (choosing)" : ""}…` : ""} You can look at any card.</span>}
        {error && <p className="error small" role="alert">{error}</p>}
      </div>
    </section>
  );

  return (
    <div className={`gl ${compact ? "compact" : ""}`}>
      <header className="gl-top">
        <span className="gl-brand">Glint</span>
        <span className="gl-sub">{isLocal() ? "One screen" : `Room ${v.code}`} · Round {v.round}</span>
        {!compact && last && <span className="gl-last" aria-live="polite"><LogText text={last.text} /></span>}
        <span className="grow" />
        {banner && <span className={`gl-turn ${myTurn ? "mine" : ""}`}>{banner}</span>}
        {compact && <button className="btn ghost sm gl-drawer-btn" onClick={() => setDrawer(true)} aria-expanded={drawer}>Patrons</button>}
        <button className="btn ghost sm gl-sound" onClick={toggleSound} aria-pressed={!muted} aria-label={muted ? "Sound is off. Turn it on" : "Sound is on. Turn it off"} title={muted ? "Sound off" : "Sound on"}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />{muted
            ? <path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            : <path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}</svg>
        </button>
        <span className="gl-menu-wrap">
          <button className="btn ghost sm" onClick={() => setMenu((m) => !m)} aria-expanded={menu}>{host && !isLocal() ? "Host" : "Menu"}</button>
          {menu && (
            <span className="gl-menu" role="menu">
              {host && !isLocal() && v.phase === "play" && current && <button role="menuitem" onClick={() => { setMenu(false); if (window.confirm(`Skip ${current.name}'s turn?`)) act(api.host({ type: "skipTurn" })); }}>Skip {current.name}'s turn</button>}
              {host && !isLocal() && v.phase === "play" && v.players.filter((p) => p.id !== v.hostId).map((p) => (
                <button key={p.id} role="menuitem" onClick={() => { setMenu(false); if (window.confirm(`Free ${p.name}'s seat? Use this if their phone died or froze: they can then rejoin from any device by picking their name.`)) act(api.host({ type: "release", playerId: p.id })); }}>Free {p.name}'s seat</button>
              ))}
              {host && v.phase === "play" && <button role="menuitem" onClick={() => { setMenu(false); if (window.confirm("End the game now? Fame counts as it stands.")) act(api.host({ type: "end" })); }}>End the game now</button>}
              <button role="menuitem" onClick={() => { setMenu(false); leaveRoom(host); }}>{isLocal() ? "Quit to games" : host ? "Close room" : "Leave game"}</button>
            </span>
          )}
        </span>
      </header>
      {status && <p className="og-status" role="status">{status}</p>}
      {v.lastRound && v.phase === "play" && <p className="gl-banner" role="status"><b>Last round.</b> Someone reached 15 fame: the round finishes, then the night ends.</p>}
      {compact ? (
        <main className="gl-main">
          {market}
          <aside className="gl-side">
            {bank}
            <p className="gl-side-info" aria-live="polite">{last && <span><LogText text={last.text} /></span>}{free && <span className="gl-side-hint">{takeHint}</span>}</p>
            {mine}
          </aside>
        </main>
      ) : (
        <>
          <main className="gl-main">
            {players}
            <div className="gl-centre">{patrons}{market}</div>
            {bank}
          </main>
          {mine}
        </>
      )}
      {compact && drawer && (
        <div className="gl-drawer-scrim" onClick={() => setDrawer(false)}>
          <aside className="gl-drawer" role="dialog" aria-label="Patrons and players" onClick={(e) => e.stopPropagation()}>
            <div className="row between"><span className="tag">Patrons · 3 fame each</span><button className="btn ghost sm" onClick={() => setDrawer(false)}>Close</button></div>
            {patrons}
            <span className="tag">Players</span>
            {players}
          </aside>
        </div>
      )}
      {prompt > 0 && <div className="gl-yourturn" key={prompt} aria-hidden="true"><span>{isLocal() && me ? `${me.name}'s turn` : "Your turn"}</span></div>}
      {flies.map((f) => <Flyer key={f.id} f={f} done={() => setFlies((all) => all.filter((x) => x.id !== f.id))} />)}
      {picked && <PickDialog v={v} me={me} picked={picked} free={free} onClose={() => setPicked(null)} act={act} busy={busy} error={error} />}
      {myTurn && v.pending?.kind === "discard" && me && <DiscardDialog n={v.pending.n} me={me} act={act} busy={busy} error={error} />}
      {myTurn && v.pending?.kind === "patron" && <PatronDialog v={v} options={v.pending.options} act={act} busy={busy} />}
      {v.phase === "over" && showResults && <Results v={v} host={host} onTable={() => setShowResults(false)} act={act} />}
    </div>
  );
}

/** Gold badges for the patrons a player has won: a crown, the name, +3. */
function PatronBadges({ ps }: { ps: Patron[] }) {
  return <>{ps.map((x) => (
    <span key={x.id} className="gl-patron-chip" title={`${x.name}: 3 fame`}>
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z" fill="currentColor" /></svg>
      {x.name}<b>+3</b>
    </span>
  ))}</>;
}

function PlayerPanel({ p, v, first, onCard }: { p: SeatView; v: GlintView; first: boolean; onCard: (c: Card) => void }) {
  const turn = v.turn === p.id;
  return (
    <section data-seat={p.id} className={`gl-player ${turn ? "turn" : ""} ${p.id === v.you ? "me" : ""} ${p.connected ? "" : "away"}`} aria-label={`${p.name}, ${p.fame} fame`}>
      <div className="gl-player-head">
        <Avatar name={p.name} index={seatIndex(v, p.id)} size={32} />
        <span className="gl-player-name">{p.name}{p.id === v.you && !isLocal() ? " (you)" : ""}<small>{turn ? "Playing now" : !p.connected ? "Away" : first ? "First player" : ""}</small></span>
        <span className="gl-fame">{p.fame}<small>fame</small></span>
      </div>
      <Tallies p={p} />
      {p.held.length > 0 && (
        <div className="gl-player-line" data-held={p.id}>
          <span className="tag">Holding</span>
          {p.held.map((c, i) => "hidden" in c ? <span key={i} className="gl-held-chip" title={`A ${TIER_NAME[c.tier].toLowerCase()}, face down`}>{NUMERAL[c.tier]}</span>
            : <button key={c.id} className="gl-held-chip" style={{ background: `var(--gl-${c.bonus})` }} onClick={() => onCard(c)} aria-label={`${p.name} holds: ${cardLabel(c)}`}>{c.fame || ""}</button>)}
        </div>
      )}
      {p.patrons.length > 0 && <div className="gl-player-line gl-patron-line"><PatronBadges ps={p.patrons} /></div>}
    </section>
  );
}

// ---------------------------------------------------------------- dialogs
function Dialog({ title, children, onClose }: { title: string; children: React.ReactNode; onClose?: () => void }) {
  useEffect(() => {
    if (!onClose) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="gl-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="gl-dialog" role="dialog" aria-modal="true" aria-label={title}>{children}</div>
    </div>
  );
}

function PickDialog({ v, me, picked, free, onClose, act, busy, error }: { v: GlintView; me?: SeatView; picked: NonNullable<Picked>; free: boolean; onClose: () => void; act: (p: Promise<Ack>) => Promise<boolean>; busy: boolean; error: string }) {
  const canHold = !!me && me.held.length < 3;
  const run = async (p: Promise<Ack>) => { if (await act(p)) onClose(); };
  if ("tier" in picked) {
    const t = picked.tier;
    return (
      <Dialog title={`${TIER_NAME[t]} deck`} onClose={onClose}>
        <div className="gl-dialog-body">
          <span className="gl-card big"><CardBack tier={t} count={v.decks[t]} /></span>
          <div className="gl-dialog-text">
            <h2>Hold a {TIER_NAME[t].toLowerCase()} face down</h2>
            <p>Draw the top card of this deck without showing anyone, keep it for later, and take a <GemIcon g="moon" size="1.3em" label="moonstone" />{v.bank.moon ? "" : " (the bank has none left)"}.</p>
            {!free && <p className="muted">You can do this on your turn.</p>}
            {free && !canHold && <p className="muted">You're already holding 3 cards.</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="gl-dialog-btns">
              <button className="btn gl-btn" disabled={!free || !canHold || busy} onClick={() => run(api.move({ type: "hold", tier: t }))}>Hold one</button>
              <button className="btn ghost sm" onClick={onClose}>Cancel</button>
            </div>
          </div>
        </div>
      </Dialog>
    );
  }
  const { card, from } = picked;
  const pay = me ? payFor(me, card) : null;
  const off = me ? Object.fromEntries(COLOURS.map((c) => [c, Math.min(me.bonus[c], card.cost[c] ?? 0)])) as Record<Colour, number> : null;
  const anyOff = !!off && COLOURS.some((c) => off[c]);
  // What's left to find after stalls and the gems in your hand, colour by colour.
  const missing = me ? Object.fromEntries(COLOURS.map((c) => [c, Math.max(0, (card.cost[c] ?? 0) - me.bonus[c] - me.gems[c])])) as Record<Colour, number> : null;
  const short = missing ? COLOURS.reduce((n, c) => n + missing[c], 0) : 0;
  const mineOrMarket = from === "market" || from === "mine";
  return (
    <Dialog title={cardLabel(card)} onClose={onClose}>
      <div className="gl-dialog-body">
        <span className="gl-card big"><CardFace card={card} /></span>
        <div className="gl-dialog-text">
          <h2 className="gl-h-gem"><GemIcon g={card.bonus} size="1.2em" label={GEM_NAME[card.bonus]} /> {TIER_NAME[card.tier]} · {card.fame} fame</h2>
          <p className="gl-p-gem">Opens a <GemIcon g={card.bonus} size="1.4em" label={GEM_NAME[card.bonus]} /> stall: 1 <GemIcon g={card.bonus} size="1.4em" label={GEM_NAME[card.bonus]} /> off every buy, for the rest of the game.</p>
          <div className="gl-sum">
            <span className="gl-sum-row"><span className="gl-sum-k">Costs</span><Gems p={card.cost} /></span>
            {me && anyOff && <span className="gl-sum-row good"><span className="gl-sum-k">Your stalls</span><span className="gl-sum-v">−</span><Gems p={off!} tone="good" /></span>}
            {me && pay && <span className="gl-sum-row"><span className="gl-sum-k">You pay</span>{sum(pay) ? <Gems p={pay} /> : <span className="good">nothing</span>}</span>}
            {me && !pay && (
              <>
                <span className="gl-sum-row bad"><span className="gl-sum-k">Missing</span><Gems p={missing!} tone="bad" /></span>
                {me.gems.moon > 0 && <span className="gl-sum-row"><span className="gl-sum-k" />Your <Gems p={{ moon: me.gems.moon }} /> cover {me.gems.moon} of the {short}.</span>}
              </>
            )}
          </div>
          {from === "other" && <p className="muted">Another player is holding this card.</p>}
          {mineOrMarket && !free && <p className="muted">You can buy or hold on your turn.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="gl-dialog-btns">
            {mineOrMarket && <button className="btn gl-btn" disabled={!free || !pay || busy} onClick={() => run(api.move({ type: "buy", card: card.id }))}>Open this stall</button>}
            {from === "market" && <button className="btn ghost sm" disabled={!free || !canHold || busy} onClick={() => run(api.move({ type: "hold", card: card.id }))}>{canHold ? <>Hold it{v.bank.moon ? <> · take 1 <GemIcon g="moon" size="1.3em" label="moonstone" /></> : ""}</> : "Holding 3 already"}</button>}
            <button className="btn ghost sm" onClick={onClose}>{mineOrMarket ? "Cancel" : "Close"}</button>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

function DiscardDialog({ n, me, act, busy, error }: { n: number; me: SeatView; act: (p: Promise<Ack>) => Promise<boolean>; busy: boolean; error: string }) {
  const [back, setBack] = useState<Gem[]>([]);
  const count = (g: Gem) => back.filter((x) => x === g).length;
  // Picking past the limit swaps out the earliest pick, so a choice can always be changed.
  const add = (g: Gem) => { if (me.gems[g] - count(g) > 0) { setBack([...(back.length >= n ? back.slice(1) : back), g]); sfx("giveback", { arg: g }); } };
  const undo = (g: Gem) => { const i = back.lastIndexOf(g); if (i >= 0) setBack(back.filter((_, j) => j !== i)); };
  return (
    <Dialog title={`Give back ${n} gems`}>
      <div className="gl-dialog-col">
        <h2>Give back {n} gem{n > 1 ? "s" : ""}</h2>
        <p>You can carry {MAX_GEMS}. Pick {n} to put back in the bank: tap a gem or + to pick it, − to change your mind. Tapping another gem once you have {n} swaps out your first pick. Nothing goes back until you press Give back.</p>
        <div className="gl-give">
          {GEMS.filter((g) => me.gems[g]).map((g) => (
            <span key={g} className={`gl-give-gem ${count(g) ? "on" : ""}`}>
              <button className="gl-give-pick" onClick={() => add(g)} disabled={me.gems[g] - count(g) < 1} aria-label={`Give back a ${GEM_NAME[g]}`}><GemIcon g={g} loose size="2.6em" /><b>{me.gems[g] - count(g)}</b><small>keep</small></button>
              <span className="gl-give-step">
                <button onClick={() => undo(g)} disabled={!count(g)} aria-label={`Keep a ${GEM_NAME[g]}`}>−</button>
                <span className="gl-give-n" aria-live="polite">{count(g)}<small>back</small></span>
                <button onClick={() => add(g)} disabled={me.gems[g] - count(g) < 1} aria-label={`Give back another ${GEM_NAME[g]}`}>+</button>
              </span>
            </span>
          ))}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="gl-dialog-btns">
          <span className="grow gl-strong">{back.length} of {n} picked</span>
          {back.length > 0 && <button className="btn ghost sm" disabled={busy} onClick={() => setBack([])}>Start over</button>}
          <button className="btn gl-btn" disabled={back.length !== n || busy} onClick={() => act(api.move({ type: "discard", gems: back }))}>{back.length === n ? "Give back and end turn" : `Pick ${n - back.length} more`}</button>
        </div>
      </div>
    </Dialog>
  );
}

function PatronDialog({ v, options, act, busy }: { v: GlintView; options: string[]; act: (p: Promise<Ack>) => Promise<boolean>; busy: boolean }) {
  const list = v.patrons.filter((p) => options.includes(p.id));
  return (
    <Dialog title="Pick who visits you">
      <div className="gl-dialog-col">
        <h2>Pick who visits you</h2>
        <p>Only one patron visits per turn. The other stays on the table for anyone.</p>
        <div className="gl-patron-pick">{list.map((p) => <button key={p.id} disabled={busy} onClick={() => act(api.move({ type: "patron", id: p.id }))}><PatronTile p={p} /></button>)}</div>
      </div>
    </Dialog>
  );
}

function Results({ v, host, onTable, act }: { v: GlintView; host: boolean; onTable: () => void; act: (p: Promise<Ack>) => Promise<boolean> }) {
  const ranked = useMemo(() => [...v.players].sort((a, b) => b.fame - a.fame || a.cards - b.cards), [v.players]);
  const winners = v.players.filter((p) => v.winners.includes(p.id));
  const w = winners[0];
  return (
    <div className="gl-scrim solid">
      <div className="gl-results" role="dialog" aria-modal="true" aria-label="Results">
        <section className="gl-winner">
          <span className="tag gold">{winners.length > 1 ? "The night's winners" : "The night's winner"}</span>
          {w && <Avatar name={w.name} index={seatIndex(v, w.id)} size={84} />}
          <h1>{winners.map((p) => p.name).join(" & ")}</h1>
          {w && <span className="gl-strong gold">{w.fame} fame</span>}
          {w && <span>{w.cards} stalls · {w.patrons.length} patron{w.patrons.length === 1 ? "" : "s"}{w.patrons.length ? ` (${w.patrons.map((p) => p.name).join(", ")})` : ""}</span>}
          <span className="muted small">Tie on fame? Whoever opened fewer stalls wins. Still tied: a shared win.</span>
        </section>
        <section className="gl-ranks">
          <span className="tag">Final fame</span>
          {ranked.map((p, i) => (
            <div key={p.id} className={`gl-rank ${p.id === v.you ? "me" : ""}`}>
              <span className="gl-rank-n">{i + 1}</span>
              <Avatar name={p.name} index={seatIndex(v, p.id)} size={40} />
              <span className="gl-player-name">{p.name}{p.id === v.you && !isLocal() ? " (you)" : ""}<small>{p.cards} stalls · {p.patrons.length} patron{p.patrons.length === 1 ? "" : "s"}</small></span>
              <span className="gl-rank-stalls">{COLOURS.map((c) => <Stall key={c} c={c} n={p.bonus[c]} />)}</span>
              <span className="gl-fame big">{p.fame}</span>
            </div>
          ))}
          <div className="gl-dialog-btns">
            <button className="btn ghost sm" onClick={() => leaveRoom(host)}>{isLocal() ? "Quit to games" : host ? "Close room" : "Back to games"}</button>
            <button className="btn ghost sm" onClick={onTable}>See the final table</button>
            {host ? <button className="btn gl-btn grow" onClick={() => act(api.host({ type: "newGame" }))}>{isLocal() ? "Play again" : "Play again · same room"}</button>
              : <span className="muted small grow">The host can start another game.</span>}
          </div>
        </section>
      </div>
    </div>
  );
}
