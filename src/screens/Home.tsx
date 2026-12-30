import { useEffect, useRef, useState } from "react";
import { MAX_NAME, type PlayMode } from "../../shared/types";
import { createRoom, join, peek, setMessage, usePhone } from "../net/phone";
import { relayEnabled } from "../net/relay";
import { forgetSavedRoom, roomAction, savedRoomInfo, savedSettings, startHost, type HostedGame } from "../net/host";
import { setMode } from "../mode";
import { goFullscreenLandscape, useAnyOrientation } from "../device";
import { unlockAudio } from "../sound";
import { InstallHint } from "../components/InstallHint";
import { GAMES, gameById, type GameInfo } from "../games/registry";
import { Back, Check, Clock, Globe, Tv, Users } from "../components/Icons";

type View = { at: "picker" } | { at: "game"; game: string } | { at: "name"; game: string } | { at: "join"; game: string };

const params = new URLSearchParams(location.search);
const initialCode = () => (params.get("room") ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
const initialView = (): View => (initialCode() ? { at: "join", game: params.get("game") ?? "offscript" } : { at: "picker" });

/** The hub: pick a game, then make or join a room for it. */
export function Home() {
  const [view, setView] = useState<View>(initialView);
  const [mode, setPlayMode] = useState<PlayMode>("online");
  const { message } = usePhone();
  const go = (v: View) => { setMessage(null); setView(v); };

  const game = "game" in view ? gameById(view.game) ?? GAMES[0] : null;
  useAnyOrientation(!game || !!game.upright); // the picker works either way up; each game says if it does
  const notice = message && <p className="notice" role="status">{message}</p>;

  if (view.at === "picker") {
    return (
      <main className="hub">
        <header className="hub-head">
          <h1 className="hub-title">Pick a <span>game</span></h1>
          <div className="row">
            <InstallHint />
            <span className="sticker">Gameshow</span>
          </div>
        </header>
        {notice}
        <SavedRoom />
        <div className="game-grid">
          {GAMES.map((g) => <GameCard key={g.id} g={g} onOpen={() => go({ at: "game", game: g.id })} />)}
        </div>
      </main>
    );
  }

  const g = game!;
  if (view.at === "game") {
    const onlineOnly = !g.modes.includes("tv") && !g.oneScreen;
    const make = () => {
      if (mode === "tv" && g.oneScreen) { unlockAudio(); goFullscreenLandscape(); setMode("local"); return; }
      if (mode === "online" || onlineOnly) return go({ at: "name", game: g.id });
      unlockAudio();
      startHost(false, { mode: "tv" });
      setMode("host");
    };
    return (
      <main className="hub hub-split">
        <section className="block game-panel" style={{ background: g.colour }}>
          <button className="btn sm back-btn" onClick={() => go({ at: "picker" })} aria-label="Back to all games"><Back /> Games</button>
          <g.Art size={110} />
          <h1 className="game-name">{g.name}</h1>
          <ol className="steps">{g.steps.map((s, i) => <li key={s}><span>{i + 1}</span>{s}</li>)}</ol>
          <p className="game-meta"><span><Users size={18} /> {g.players[0]}–{g.players[1]} players</span><span><Clock size={18} /> about {g.minutes} min</span></p>
        </section>
        <section className="hub-side">
          {notice}
          <span className="tag" id="mode-label">How are you playing?</span>
          <div className="mode-pick" role="radiogroup" aria-labelledby="mode-label">
            <ModeTile on={mode === "online" || onlineOnly} onPick={() => setPlayMode("online")} icon={<Globe size={22} />} title="Online" text="Each on your own screen, from anywhere" />
            {g.oneScreen
              ? <ModeTile on={mode === "tv"} onPick={() => setPlayMode("tv")} icon={<Tv size={22} />} title="One screen" text="Everyone takes turns on this device, like a board game" />
              : onlineOnly
              ? <ModeTile on={false} disabled onPick={() => {}} icon={<Tv size={22} />} title="One TV" text="Not for this game: everyone needs their own table view" />
              : <ModeTile on={mode === "tv"} onPick={() => setPlayMode("tv")} icon={<Tv size={22} />} title="One TV" text="Same room: this screen on the TV, phones join" />}
          </div>
          <button className="btn primary" onClick={make}>{mode === "online" || onlineOnly ? "Make a room" : g.oneScreen ? "Set up the players" : "Host on this screen"}</button>
          <button className="btn ghost" onClick={() => go({ at: "join", game: g.id })}>Join a friend's room</button>
        </section>
      </main>
    );
  }

  if (view.at === "name") return <HostName g={g} onBack={() => go({ at: "game", game: g.id })} />;
  return <JoinForm g={g} onBack={() => go({ at: "game", game: g.id })} notice={notice} />;
}

function GameCard({ g, onOpen }: { g: GameInfo; onOpen: () => void }) {
  const body = (
    <>
      {!g.ready && <span className="sticker soon">Coming soon</span>}
      <span className="game-art"><g.Art size={g.ready ? 130 : 90} /></span>
      <span className="game-card-name">{g.name}</span>
      <span className="game-card-pitch">{g.pitch}</span>
      {g.ready && <span className="game-meta"><span><Users size={18} /> {g.players[0]}–{g.players[1]}</span><span><Clock size={18} /> {g.minutes} min</span></span>}
    </>
  );
  return g.ready
    ? <button className="block game-card" style={{ background: g.colour }} onClick={onOpen}>{body}</button>
    : <div className="block game-card" style={{ background: g.colour }} aria-disabled="true">{body}</div>;
}

function ModeTile({ on, onPick, icon, title, text, disabled }: { on: boolean; onPick: () => void; icon: React.ReactNode; title: string; text: string; disabled?: boolean }) {
  return (
    <button role="radio" aria-checked={on} className={`mode-tile ${on ? "on" : ""}`} onClick={onPick} disabled={disabled}>
      {on && <span className="mode-check"><Check /></span>}
      {icon}
      <span className="mode-title">{title}</span>
      <span className="mode-text">{text}</span>
    </button>
  );
}

/** Offers back a room this laptop opened earlier and never closed. */
function SavedRoom() {
  const [saved, setSaved] = useState(savedRoomInfo);
  if (!saved) return null;
  const g = gameById(saved.game) ?? GAMES[0];
  const back = () => { unlockAudio(); startHost(true); setMode("host"); };
  const close = () => { forgetSavedRoom(); setSaved(null); };
  return (
    <section className="block saved-room" aria-label="Your open room">
      <g.Art size={44} />
      <p><b>Your {g.name} room {saved.code} is still open</b> ({saved.mode === "online" ? "Online" : "One TV"})</p>
      <div className="row">
        <button className="btn sm primary" onClick={back}>Back to room</button>
        <button className="btn sm" onClick={close}>Close it</button>
      </div>
    </section>
  );
}

function HostName({ g, onBack }: { g: GameInfo; onBack: () => void }) {
  const [name, setName] = useState(() => localStorage.getItem("offscript.hostName") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const open = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    unlockAudio();
    if (!g.upright) goFullscreenLandscape();
    if (relayEnabled) {
      // The relay runs the room, so this device can lock or leave without stopping the game.
      localStorage.setItem("offscript.hostName", name.trim());
      forgetSavedRoom();
      setBusy(true);
      setError("");
      const r = await createRoom(g.id, name.trim());
      setBusy(false);
      if (!r.ok) return setError(r.error);
      const settings = g.id === "offscript" && savedSettings();
      if (settings) void roomAction({ type: "settings", settings });
      return setMode("phone");
    }
    startHost(false, { mode: "online", hostName: name.trim(), game: g.id as HostedGame });
    setMode("host");
  };
  return (
    <main className="hub">
      <header className="hub-head"><button className="btn sm ghost" onClick={onBack} aria-label={`Back to ${g.name}`}><Back /> {g.name}</button></header>
      <form className="hub-split narrow" onSubmit={open}>
        <section className="stack">
          <span className="tag" style={{ color: g.colour }}>{g.name} · online</span>
          <h1 className="hub-title">Make a room</h1>
          <p className="muted">You'll play too, with the host buttons on your screen. Friends join with the code from wherever they are.</p>
        </section>
        <section className="stack">
          <label className="field"><span className="tag">Your name</span>
            <input className="input-light" value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME * 2} autoComplete="nickname" autoFocus />
          </label>
          <button className="btn primary" disabled={busy || !name.trim()}>{busy ? "Opening…" : "Open the room"}</button>
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </form>
    </main>
  );
}

function JoinForm({ g, onBack, notice }: { g: GameInfo; onBack: () => void; notice: React.ReactNode }) {
  const [code, setCode] = useState(initialCode());
  const [name, setName] = useState("");
  const [openNames, setOpenNames] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  // Connect to the room as soon as 4 letters are in, to list names the host already added.
  useEffect(() => {
    setOpenNames(null);
    if (code.length !== 4) { setError(""); return; }
    let live = true;
    setLooking(true);
    peek(code).then((r) => {
      if (!live) return;
      setLooking(false);
      if (r.ok) { setError(""); setOpenNames(r.openNames); nameRef.current?.focus(); }
      else setError(r.error);
    });
    return () => { live = false; };
  }, [code]);

  const submit = async (asName: string) => {
    unlockAudio();
    if (!g.upright) goFullscreenLandscape();
    setBusy(true);
    setError("");
    const r = await join(code, asName);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    history.replaceState(null, "", location.pathname);
    setMode("phone");
  };

  return (
    <main className="hub">
      <header className="hub-head"><button className="btn sm ghost" onClick={onBack} aria-label={`Back to ${g.name}`}><Back /> {g.name}</button></header>
      <form className="hub-split narrow" onSubmit={(e) => { e.preventDefault(); submit(name); }}>
        <section className="stack">
          <span className="tag" style={{ color: g.colour }}>{g.name}</span>
          <h1 className="hub-title">Join a room</h1>
          <p className="muted" id="code-help">{looking ? "Finding the room…" : "Type the 4 letters the host sent you. An invite link fills them in for you."}</p>
          {notice}
        </section>
        <section className="stack">
          <label className="field"><span className="tag">Room code</span>
            <input
              className="code-input" value={code} inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
              placeholder="ABCD" aria-describedby="code-help"
            />
          </label>
          {openNames && openNames.length > 0 && (
            <div className="field">
              <span className="tag">Tap your name</span>
              <div className="chips">
                {openNames.map((n) => <button type="button" key={n} className="chip" disabled={busy} onClick={() => submit(n)}>{n}</button>)}
              </div>
            </div>
          )}
          <label className="field"><span className="tag">{openNames && openNames.length > 0 ? "Or type your name" : "Your name"}</span>
            <input ref={nameRef} className="input-light" value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME * 2} autoComplete="nickname" />
          </label>
          <button className="btn primary" disabled={busy || code.length !== 4 || !name.trim()}>{busy ? "Joining…" : "Join"}</button>
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </form>
    </main>
  );
}
