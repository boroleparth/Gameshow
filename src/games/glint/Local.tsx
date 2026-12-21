// Glint on one screen: everyone sits round one laptop, tablet or TV and takes
// turns. The game runs right here (no room, no network) and is saved on this
// device, so a reload carries on.
import { useEffect, useMemo, useState } from "react";
import { GameError, randomInt } from "../../../shared/room";
import { GlintRoom, MAX_SEATS, MIN_SEATS, type GlintSnapshot } from "../../../shared/glint/game";
import type { PlayerState } from "../../../shared/types";
import { MAX_NAME } from "../../../shared/types";
import { setMode } from "../../mode";
import { Avatar } from "../../components/Avatar";
import { GlintArt } from "./art";
import { GlintGame, GlintSettings, setGlintApi } from "./Glint";
import "./glint.css";

const SAVE_KEY = "glint.local";
const NAMES_KEY = "glint.localNames";

/** A one-screen game in progress on this device, if any. */
export function hasLocalGame(): boolean {
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null"); return s?.phase === "play"; } catch { return false; }
}
export function forgetLocalGame() { try { localStorage.removeItem(SAVE_KEY); } catch { /* storage blocked */ } }

function load(): GlintRoom | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null") as GlintSnapshot | null;
    return s?.game === "glint" ? GlintRoom.restore(s) : null;
  } catch { return null; }
}

export function GlintLocal() {
  const [room, setRoom] = useState<GlintRoom | null>(load);
  const [tick, setTick] = useState(0);
  const save = (r: GlintRoom) => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(r.snapshot())); } catch { /* storage blocked */ } setTick((n) => n + 1); };
  const quit = () => { forgetLocalGame(); setGlintApi(null); setMode("home"); };

  // The table's buttons act on the game on this device.
  const run = (f: (r: GlintRoom) => void) => {
    if (!room) return Promise.resolve({ ok: false, error: "No game." });
    try { f(room); save(room); return Promise.resolve({ ok: true }); }
    catch (e) { return Promise.resolve({ ok: false, error: e instanceof GameError ? e.message : "Something went wrong." }); }
  };
  setGlintApi({
    move: (m) => run((r) => r.move(r.current!.id, m)),
    host: (a) => run((r) => {
      if (a.type === "start") r.start();
      else if (a.type === "newGame") r.newGame();
      else if (a.type === "end") r.end();
      else if (a.type === "skipTurn") r.skipTurn();
    }),
    quit,
  });
  useEffect(() => () => setGlintApi(null), []);

  const state = useMemo<PlayerState | null>(() => {
    if (!room || room.phase === "lobby") return null;
    const you = room.phase === "play" ? room.current!.id : null;
    const v = room.view(you, true);
    v.hostId = you ?? v.hostId; // whoever is playing has the menu
    v.players = v.players.map((p) => ({ ...p, connected: true }));
    return { code: "", playerId: you ?? "", sound: true, me: { kind: "lobby", name: "" }, glint: v };
  }, [room, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  if (room && room.phase === "over" && state?.glint) state.glint.you = state.glint.hostId;
  if (!state || !room) {
    const names = room?.players.map((p) => p.name);
    return <Setup initial={names} onBack={quit} onStart={(ns) => {
      const r = new GlintRoom("LOCL", randomInt);
      for (const n of ns) r.join(n);
      r.start();
      save(r);
      setRoom(r);
    }} />;
  }
  return <GlintGame state={state} />;
}

function Setup({ initial, onStart, onBack }: { initial?: string[]; onStart: (names: string[]) => void; onBack: () => void }) {
  const [names, setNames] = useState<string[]>(() => {
    if (initial?.length) return initial;
    try { const n = JSON.parse(localStorage.getItem(NAMES_KEY) ?? "null"); if (Array.isArray(n) && n.length >= 2) return n.slice(0, MAX_SEATS).map(String); } catch { /* none */ }
    return ["", ""];
  });
  const clean = names.map((n) => n.trim());
  const dupes = new Set(clean.filter((n, i) => n && clean.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i));
  const ready = clean.length >= MIN_SEATS && clean.every(Boolean) && !dupes.size;
  const set = (i: number, v: string) => setNames(names.map((n, j) => (j === i ? v : n)));
  const start = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    try { localStorage.setItem(NAMES_KEY, JSON.stringify(clean)); } catch { /* storage blocked */ }
    onStart(clean);
  };
  const each = names.length <= 2 ? 4 : names.length === 3 ? 5 : 7;
  return (
    <div className="gl gl-local-setup">
      <header className="gl-top">
        <span className="gl-brand">Glint</span>
        <span className="gl-sub">One screen</span>
        <span className="grow" />
        <button className="btn ghost sm" onClick={onBack}>Back to games</button>
      </header>
      <main className="gl-setup">
        <section className="gl-setup-info">
          <GlintArt size={120} />
          <h1>Everyone plays on this screen</h1>
          <p>Sit round one laptop, tablet or TV and take turns, like a board game. The tray at the bottom always shows whoever is playing now, and the turn passes on by itself.</p>
          <p className="muted">No room code and no phones. The game is saved on this device, so a reload carries on.</p>
        </section>
        <form className="gl-setup-form" onSubmit={start}>
          <div className="row between"><h2>Who's playing?</h2><span className="muted small">{names.length} of {MAX_SEATS} seats</span></div>
          {names.map((n, i) => (
            <div className={`gl-setup-row ${dupes.has(n.trim()) ? "bad" : ""}`} key={i}>
              <Avatar name={n.trim() || String(i + 1)} index={i} size={44} />
              <label className="grow"><span>Player {i + 1}</span>
                <input value={n} onChange={(e) => set(i, e.target.value)} maxLength={MAX_NAME} placeholder="Name" autoFocus={i === 0 && !n} autoComplete="off" />
              </label>
              {names.length > MIN_SEATS && <button type="button" className="btn ghost sm" onClick={() => setNames(names.filter((_, j) => j !== i))} aria-label={`Remove player ${i + 1}`}>×</button>}
            </div>
          ))}
          {names.length < MAX_SEATS && <button type="button" className="gl-setup-add" onClick={() => setNames([...names, ""])}>+ Add a player</button>}
          {dupes.size > 0 && <p className="error small" role="alert">Two players have the same name. Add a letter to one.</p>}
          <p className="muted small">Turn order is shuffled when the game starts. The bank gets {each} of each gem for {names.length} players, plus 5 moonstones. Win at 15 fame.</p>
          <GlintSettings />
          <button className="btn gl-btn" disabled={!ready}>Start game · {names.length} players</button>
        </form>
      </main>
    </div>
  );
}
