import { useEffect, useRef, useState } from "react";
import type { Ack } from "../../shared/types";
import { MAX_NAME } from "../../shared/types";
import { socket, call } from "../socket";
import { loadHostName, loadSettings, saveHostName, saveSession } from "../session";
import { useStore } from "../store";
import { goFullscreenLandscape } from "../device";
import { unlockAudio } from "../sound";
import { InstallHint } from "../components/InstallHint";

type Mode = "menu" | "host" | "join";

const initialCode = () => (new URLSearchParams(location.search).get("room") ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

export function Home() {
  const [mode, setMode] = useState<Mode>(initialCode() ? "join" : "menu");
  const { message, setMessage, connected } = useStore();

  const go = (m: Mode) => { setMessage(null); setMode(m); };

  return (
    <main className="home">
      <section className="home-brand">
        <h1 className="logo">Off<span>Script</span></h1>
        <p className="tagline">Everyone gets a weird question. Someone got a different one.</p>
        <InstallHint />
      </section>

      <section className="home-panel">
        {message && <p className="notice" role="status">{message}</p>}
        {!connected && <p className="small muted" role="status">Connecting to the game server…</p>}
        {mode === "menu" && (
          <div className="stack">
            <button className="btn primary big" onClick={() => go("host")}>Host a game</button>
            <button className="btn big" onClick={() => go("join")}>Join a game</button>
            <p className="small muted">One phone each. 4 to 20 players.</p>
          </div>
        )}
        {mode === "host" && <HostForm onBack={() => go("menu")} />}
        {mode === "join" && <JoinForm onBack={() => go("menu")} />}
      </section>
    </main>
  );
}

function HostForm({ onBack }: { onBack: () => void }) {
  const [name, setName] = useState(loadHostName());
  const [playing, setPlaying] = useState(loadSettings()?.hostPlaying ?? true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockAudio();
    goFullscreenLandscape();
    setBusy(true);
    setError("");
    const hostName = name.trim() || "Host";
    const r = await call<Ack<{ code: string; hostToken: string }>>((cb) =>
      socket.emit("room:create", { hostName, settings: { ...loadSettings(), hostPlaying: playing } }, cb));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    saveHostName(hostName);
    saveSession({ role: "host", code: r.code, hostToken: r.hostToken });
  };

  return (
    <form className="stack" onSubmit={create}>
      <h2>Host a game</h2>
      <label className="field">
        <span>Your name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME * 2} placeholder="Host" autoComplete="nickname" />
      </label>
      <label className="check">
        <input type="checkbox" checked={playing} onChange={(e) => setPlaying(e.target.checked)} />
        <span>I'm playing too</span>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn ghost" onClick={onBack}>Back</button>
        <button className="btn primary" disabled={busy || !socket.connected}>{busy ? "Opening…" : "Open a room"}</button>
      </div>
    </form>
  );
}

function JoinForm({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState(initialCode());
  const [name, setName] = useState("");
  const [openNames, setOpenNames] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const { connected } = useStore();

  // Look the room up as soon as 4 letters are in, to list names the host already added.
  useEffect(() => {
    setOpenNames(null);
    if (code.length !== 4 || !connected) return;
    let live = true;
    call<Ack<{ openNames: string[] }>>((cb) => socket.emit("room:peek", { code }, cb)).then((r) => {
      if (!live) return;
      if (r.ok) { setError(""); setOpenNames(r.openNames); nameRef.current?.focus(); }
      else setError(r.error);
    });
    return () => { live = false; };
  }, [code, connected]);

  const join = async (asName: string) => {
    unlockAudio();
    goFullscreenLandscape();
    setBusy(true);
    setError("");
    const r = await call<Ack<{ playerId: string; token: string }>>((cb) => socket.emit("player:join", { code, name: asName }, cb));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    saveSession({ role: "player", code, playerId: r.playerId, token: r.token });
    history.replaceState(null, "", location.pathname);
  };

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); join(name); }}>
      <h2>Join a game</h2>
      <label className="field">
        <span>Room code</span>
        <input
          className="code-input" value={code} inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
          placeholder="ABCD" aria-describedby="code-help"
        />
        <span id="code-help" className="small muted">The 4 letters on the host's phone, or scan its QR code.</span>
      </label>
      {openNames && openNames.length > 0 && (
        <div className="field">
          <span>Tap your name</span>
          <div className="chips">
            {openNames.map((n) => (
              <button type="button" key={n} className="chip" disabled={busy} onClick={() => join(n)}>{n}</button>
            ))}
          </div>
        </div>
      )}
      <label className="field">
        <span>{openNames && openNames.length > 0 ? "Or type your name" : "Your name"}</span>
        <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME * 2} autoComplete="nickname" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="button" className="btn ghost" onClick={onBack}>Back</button>
        <button className="btn primary" disabled={busy || code.length !== 4 || !name.trim() || !connected}>{busy ? "Joining…" : "Join"}</button>
      </div>
    </form>
  );
}
