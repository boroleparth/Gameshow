import { useEffect, useRef, useState } from "react";
import { MAX_NAME } from "../../shared/types";
import { join, peek, setMessage, usePhone } from "../net/phone";
import { startHost } from "../net/host";
import { setMode } from "../mode";
import { goFullscreenLandscape } from "../device";
import { unlockAudio } from "../sound";
import { InstallHint } from "../components/InstallHint";

type View = "menu" | "join";

const initialCode = () => (new URLSearchParams(location.search).get("room") ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

export function Home() {
  const [view, setView] = useState<View>(initialCode() ? "join" : "menu");
  const { message } = usePhone();

  const host = () => {
    unlockAudio();
    setMessage(null);
    startHost(false);
    setMode("host");
  };

  return (
    <main className="home">
      <section className="home-brand">
        <h1 className="logo">Off<span>Script</span></h1>
        <p className="tagline">Everyone gets a weird question. Someone got a different one.</p>
        <InstallHint />
      </section>

      <section className="home-panel">
        {message && <p className="notice" role="status">{message}</p>}
        {view === "menu" ? (
          <div className="stack">
            <button className="btn primary big" onClick={() => { setMessage(null); setView("join"); }}>Join a game</button>
            <button className="btn big" onClick={host}>Host on this screen</button>
            <p className="small muted">Host on a laptop connected to the TV. Everyone else joins on their own phone. 4 to 20 players.</p>
          </div>
        ) : (
          <JoinForm onBack={() => setView("menu")} />
        )}
      </section>
    </main>
  );
}

function JoinForm({ onBack }: { onBack: () => void }) {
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
    goFullscreenLandscape();
    setBusy(true);
    setError("");
    const r = await join(code, asName);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    history.replaceState(null, "", location.pathname);
    setMode("phone");
  };

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); submit(name); }}>
      <h2>Join a game</h2>
      <div className="join-fields">
      <label className="field">
        <span>Room code</span>
        <input
          className="code-input" value={code} inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
          placeholder="ABCD" aria-describedby="code-help"
        />
        <span id="code-help" className="small muted">{looking ? "Finding the room…" : "The 4 letters on the TV, or scan its QR code."}</span>
      </label>
      {openNames && openNames.length > 0 && (
        <div className="field">
          <span>Tap your name</span>
          <div className="chips">
            {openNames.map((n) => (
              <button type="button" key={n} className="chip" disabled={busy} onClick={() => submit(n)}>{n}</button>
            ))}
          </div>
        </div>
      )}
      <label className="field">
        <span>{openNames && openNames.length > 0 ? "Or type your name" : "Your name"}</span>
        <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME * 2} autoComplete="nickname" />
      </label>
      </div>
      <div className="row">
        <button type="button" className="btn ghost" onClick={onBack}>Back</button>
        <button className="btn primary" disabled={busy || code.length !== 4 || !name.trim()}>{busy ? "Joining…" : "Join"}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}
