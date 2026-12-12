import { useEffect, useRef, useState } from "react";
import type { ClientState, HostAction, HostPlayer, HostView, Settings } from "../../shared/types";
import { CATEGORIES, MAX_NAME, MAX_PLAYERS, MIN_PLAYERS } from "../../shared/types";
import { hostAction } from "../socket";
import { saveSettings } from "../session";
import { useStore } from "../store";
import { Qr } from "../components/Qr";
import { InstallHint } from "../components/InstallHint";
import { PlayerScreen } from "./PlayerScreen";

type Tab = "host" | "me";

export function HostScreen({ state }: { state: ClientState }) {
  const h = state.host!;
  const me = state.me;
  const inRound = !!me && me.kind !== "lobby" && me.kind !== "gameover" && me.kind !== "waiting";
  const [tab, setTab] = useState<Tab>("host");
  const roundId = me && "roundId" in me ? me.roundId : "";

  // When a round is dealt and the host is playing, jump to their own question.
  const lastRound = useRef(roundId);
  useEffect(() => {
    if (roundId && roundId !== lastRound.current && me?.kind === "question") setTab("me");
    lastRound.current = roundId;
  }, [roundId, me?.kind]);
  useEffect(() => { if (!inRound) setTab("host"); }, [inRound]);

  return (
    <div className="host-wrap">
      {inRound && (
        <nav className="tabs" role="tablist" aria-label="Host or your question">
          <button role="tab" aria-selected={tab === "host"} className={tab === "host" ? "on" : ""} onClick={() => setTab("host")}>Host</button>
          <button role="tab" aria-selected={tab === "me"} className={tab === "me" ? "on" : ""} onClick={() => setTab("me")}>My question</button>
        </nav>
      )}
      {tab === "me" && me && inRound
        ? <PlayerScreen me={me} code={state.code} sound={state.sound} />
        : <HostPanel h={h} />}
    </div>
  );
}

function useAction() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (a: HostAction) => {
    setBusy(true);
    const r = await hostAction(a);
    setBusy(false);
    setError(r.ok ? "" : r.error);
    return r.ok;
  };
  return { run, error, busy, setError };
}

function HostPanel({ h }: { h: HostView }) {
  const { run, error, busy } = useAction();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const joinUrl = `${location.origin}/?room=${h.code}`;
  const roundPlayers = h.players.filter((p) => p.inRound);
  const lockedCount = roundPlayers.filter((p) => p.locked).length;
  const allLocked = roundPlayers.length > 0 && lockedCount === roundPlayers.length;
  const lastRound = !!h.settings.rounds && h.roundNumber >= h.settings.rounds;

  let primary: { label: string; action: HostAction; disabled?: boolean } | null = null;
  const secondary: { label: string; action: HostAction; confirm?: string }[] = [];
  let status = "";

  switch (h.phase) {
    case "lobby":
      primary = { label: "Start round", action: { type: "start" }, disabled: h.readyCount < MIN_PLAYERS };
      status = h.readyCount < MIN_PLAYERS
        ? `Need at least ${MIN_PLAYERS} players (${h.readyCount} with a phone so far)`
        : `${h.readyCount} players ready`;
      break;
    case "question":
      status = `${lockedCount} of ${roundPlayers.length} answered`;
      primary = allLocked ? { label: "Reveal", action: { type: "reveal" } } : null;
      if (!allLocked) secondary.push({ label: "Force reveal", action: { type: "forceReveal" }, confirm: "Reveal now? Players who haven't locked in will show no answer." });
      secondary.push({ label: "Skip round", action: { type: "skip" }, confirm: "Deal a new pair to everyone? Answers so far are thrown away." });
      break;
    case "reveal":
      status = "Argue out loud, then vote: point on the count of three.";
      primary = { label: "Show imposter", action: { type: "showImposter" } };
      break;
    case "imposter":
      status = lastRound ? "That was the last round." : `Round ${h.roundNumber} done.`;
      primary = lastRound ? { label: "End game", action: { type: "end" } } : { label: "Next round", action: { type: "next" } };
      if (!lastRound) secondary.push({ label: "End game", action: { type: "end" }, confirm: "End the game and show the summary?" });
      break;
    case "gameover":
      status = "Game over";
      primary = { label: "New game", action: { type: "newGame" } };
      break;
  }

  const fire = async (a: { action: HostAction; confirm?: string }) => {
    if (a.confirm && !window.confirm(a.confirm)) return;
    await run(a.action);
  };

  return (
    <div className="screen host">
      <aside className="host-left">
        <p className="small muted">Room code</p>
        <p className="room-code" aria-label={`Room code ${h.code.split("").join(" ")}`}>{h.code}</p>
        <Qr value={joinUrl} label={`QR code to join room ${h.code}`} />
        <p className="small muted join-url">{location.host}</p>
        <div className="row wrap">
          <button className="btn ghost small" onClick={() => setSettingsOpen(true)}>Settings</button>
          <InstallHint />
        </div>
      </aside>

      <section className="host-right">
        <header className="host-head">
          <h1>{h.phase === "lobby" ? "Lobby" : h.phase === "gameover" ? "Game over" : `Round ${h.roundNumber}`}</h1>
          <p className="host-status" role="status" aria-live="polite">{status}</p>
        </header>
        {h.notice && <p className="notice" role="status">{h.notice}</p>}

        {h.phase === "reveal" && h.main && (
          <div className="host-band"><span className="band-label">Main question</span><span className="band-q">{h.main}</span></div>
        )}
        {h.phase === "imposter" && h.imposterNames && (
          <div className="host-imposter" role="status">
            <p className="small">{h.imposterNames.length > 1 ? "The imposters were" : "The imposter was"}</p>
            <p className="imposter-name"><span aria-hidden="true">🕵️ </span>{h.imposterNames.join(" and ")}</p>
            <p className="small">Their question: <b>{h.decoy}</b></p>
            <p className="small muted">Everyone else: {h.main}</p>
          </div>
        )}
        {h.phase === "gameover" ? <Summary h={h} /> : <PlayerList h={h} />}
        {h.phase === "lobby" && <AddName count={h.players.filter((p) => !p.isHost).length + (h.settings.hostPlaying ? 1 : 0)} />}
      </section>

      <footer className="host-foot">
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          {secondary.map((s) => (
            <button key={s.label} className="btn ghost" disabled={busy} onClick={() => fire(s)}>{s.label}</button>
          ))}
          {(h.phase === "lobby" || h.phase === "gameover") && (
            <button className="btn ghost" onClick={async () => {
              if (window.confirm("Close the room for everyone?")) { await run({ type: "closeRoom" }); useStore.getState().leave("You closed the room."); }
            }}>Close room</button>
          )}
          {primary && (
            <button className="btn primary big grow" disabled={busy || primary.disabled} onClick={() => fire(primary!)}>{primary.label}</button>
          )}
          {!primary && h.phase === "question" && (
            <p className="waiting-note">Waiting for everyone to lock in…</p>
          )}
        </div>
      </footer>

      {settingsOpen && <SettingsDialog h={h} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

function PlayerList({ h }: { h: HostView }) {
  const inRound = h.phase === "question" || h.phase === "reveal" || h.phase === "imposter";
  return (
    <ul className="players" aria-label="Players">
      {h.players
        .filter((p) => !(p.isHost && !h.settings.hostPlaying && !p.inRound))
        .map((p) => <PlayerRow key={p.id} p={p} h={h} inRound={inRound} />)}
    </ul>
  );
}

function PlayerRow({ p, h, inRound }: { p: HostPlayer; h: HostView; inRound: boolean }) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(p.name);
  const { run, error } = useAction();
  const canManage = h.phase !== "question" && h.phase !== "reveal";

  const tick = h.phase === "question" && p.inRound
    ? (p.locked ? <span className="tick" aria-label="Locked in">✓</span> : <span className="tick pending" aria-label="Still answering">…</span>)
    : null;
  const status = p.isHost ? "Host" : !p.claimed ? "No phone yet" : !p.connected ? "Offline" : inRound && !p.inRound ? "Next round" : "";

  return (
    <li className={`player ${p.locked ? "locked" : ""}`}>
      <div className="player-main">
        <span className={`dot ${p.connected ? "on" : ""}`} aria-hidden="true" />
        {renaming ? (
          <form className="row grow" onSubmit={async (e) => { e.preventDefault(); if (await run({ type: "rename", playerId: p.id, name })) setRenaming(false); }}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME * 2} autoFocus aria-label={`New name for ${p.name}`} />
            <button className="btn small primary">Save</button>
            <button type="button" className="btn small ghost" onClick={() => { setRenaming(false); setName(p.name); }}>Cancel</button>
          </form>
        ) : (
          <>
            <span className="player-name">{p.name}</span>
            {status && <span className="badge">{status}</span>}
            {tick}
            {canManage && (
              <button className="btn icon ghost" aria-expanded={open} aria-label={`Options for ${p.name}`} onClick={() => setOpen(!open)}>⋯</button>
            )}
          </>
        )}
      </div>
      {open && !renaming && canManage && (
        <div className="row player-actions">
          <button className="btn small ghost" onClick={() => { setRenaming(true); setOpen(false); }}>Rename</button>
          {!p.isHost && p.claimed && (
            <button className="btn small ghost" onClick={() => { if (window.confirm(`Sign ${p.name}'s phone out of this seat? Another phone can then join as ${p.name}.`)) run({ type: "kick", playerId: p.id }); }}>Kick device</button>
          )}
          {!p.isHost && (
            <button className="btn small ghost danger" onClick={() => { if (window.confirm(`Remove ${p.name} from the room?`)) run({ type: "remove", playerId: p.id }); }}>Remove</button>
          )}
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </li>
  );
}

function AddName({ count }: { count: number }) {
  const [name, setName] = useState("");
  const { run, error } = useAction();
  const full = count >= MAX_PLAYERS;
  return (
    <form className="add-name" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && (await run({ type: "addName", name }))) setName(""); }}>
      <div className="row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={full ? "Room is full" : "Add a name"} maxLength={MAX_NAME * 2} disabled={full} aria-label="Add a player's name" />
        <button className="btn" disabled={full || !name.trim()}>Add</button>
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      <p className="small muted">{count} / {MAX_PLAYERS} seats. Names you add here can be tapped on the join screen.</p>
    </form>
  );
}

function Summary({ h }: { h: HostView }) {
  if (h.history.length === 0) return <p className="muted">No rounds were played.</p>;
  return (
    <div className="summary">
      <table>
        <thead><tr><th scope="col">#</th><th scope="col">Main question</th><th scope="col">Decoy</th><th scope="col">Imposter</th></tr></thead>
        <tbody>
          {h.history.map((r) => (
            <tr key={r.n}><td>{r.n}</td><td>{r.main}</td><td>{r.decoy}</td><td>{r.imposterNames.join(", ")}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SettingsDialog({ h, onClose }: { h: HostView; onClose: () => void }) {
  const s = h.settings;
  const { run, error } = useAction();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);

  const set = async (patch: Partial<Settings>) => {
    if (await run({ type: "settings", settings: patch })) saveSettings({ ...s, ...patch });
  };
  const toggleCat = (id: string) => {
    const cats = s.categories.includes(id) ? s.categories.filter((c) => c !== id) : [...s.categories, id];
    set({ categories: cats });
  };

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="settings-title">
      <h2 id="settings-title">Settings</h2>
      <div className="settings-grid">
        <label className="check"><input type="checkbox" checked={s.hostPlaying} onChange={(e) => set({ hostPlaying: e.target.checked })} /><span>Host is playing</span></label>
        <label className="check"><input type="checkbox" checked={s.sound} onChange={(e) => set({ sound: e.target.checked })} /><span>Sound</span></label>

        <label className="field"><span>Imposters</span>
          <select value={s.imposters} onChange={(e) => set({ imposters: Number(e.target.value) as 1 | 2 })}>
            <option value={1}>1</option>
            <option value={2}>2 (with 10+ players)</option>
          </select>
        </label>
        <label className="field"><span>Rounds</span>
          <select value={s.rounds ?? 0} onChange={(e) => set({ rounds: Number(e.target.value) || null })}>
            <option value={0}>Unlimited</option>
            {Array.from({ length: 18 }, (_, i) => i + 3).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="field"><span>Answer length</span>
          <select value={s.answerLength} onChange={(e) => set({ answerLength: Number(e.target.value) as 30 | 50 | 80 })}>
            <option value={30}>30 characters</option>
            <option value={50}>50 characters</option>
            <option value={80}>80 characters</option>
          </select>
        </label>
        <div className="field"><span>Spice</span>
          <div className="row">
            <select aria-label="Mildest spice" value={s.spiceMin} onChange={(e) => set({ spiceMin: Number(e.target.value) as 1 | 2 | 3 })}>
              {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <span>to</span>
            <select aria-label="Spiciest" value={s.spiceMax} onChange={(e) => set({ spiceMax: Number(e.target.value) as 1 | 2 | 3 })}>
              {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
      </div>
      <fieldset className="cats">
        <legend>Categories</legend>
        {CATEGORIES.map((c) => (
          <label key={c.id} className="check"><input type="checkbox" checked={s.categories.includes(c.id)} onChange={() => toggleCat(c.id)} /><span>{c.label}</span></label>
        ))}
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="small muted">{h.bankSize} question pairs in the bank. Settings are saved on this phone.</p>
      <div className="row end"><button className="btn primary" onClick={() => ref.current?.close()}>Done</button></div>
    </dialog>
  );
}
