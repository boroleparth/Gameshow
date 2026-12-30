import { useEffect, useRef, useState } from "react";
import type { HostAction, HostPlayer, HostView, ScoreLine, Settings } from "../../shared/types";
import { CATEGORIES, MAX_NAME, MAX_PLAYERS, MIN_PLAYERS } from "../../shared/types";
import { closeRoom, hostAction, roomAction, useHost } from "../net/host";
import { setMode } from "../mode";
import { Qr } from "../components/Qr";
import { Avatar } from "../components/Avatar";
import { Gear, Tv as TvIcon } from "../components/Icons";
import { play, unlockAudio } from "../sound";

/** The host laptop's screen, shown on the TV for the whole room. */
export function HostScreen() {
  const { view, status, error } = useHost();
  if (!view) return <div className="tv"><div className="tv-center"><h1 className="tv-huge">Opening a room…</h1></div></div>;
  return <Tv h={view} status={status} error={error} />;
}

interface Btn { label: string; key: string; action: HostAction | (() => void); primary?: boolean; disabled?: boolean; confirm?: string }

function Tv({ h, status, error }: { h: HostView; status: string; error: string | null }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(false);
  const [actionError, setActionError] = useState("");
  const joinUrl = `${location.origin}${import.meta.env.BASE_URL}?room=${h.code}`;
  const displayUrl = `${location.host}${import.meta.env.BASE_URL}`.replace(/\/$/, "");
  const roundPlayers = h.players.filter((p) => p.inRound);
  const lockedCount = roundPlayers.filter((p) => p.locked).length;
  const allLocked = roundPlayers.length > 0 && lockedCount === roundPlayers.length;
  const lastRound = !!h.settings.rounds && h.roundNumber >= h.settings.rounds;

  useTvSounds(h);

  const run = (b: Btn) => {
    if (b.disabled) return;
    if (b.confirm && !window.confirm(b.confirm)) return;
    unlockAudio();
    if (typeof b.action === "function") return b.action();
    const r = hostAction(b.action);
    setActionError(r.ok ? "" : r.error);
  };

  const left: Btn[] = [];
  const right: Btn[] = [];
  switch (h.phase) {
    case "lobby":
      left.push({ label: "+ Add a name", key: "N", action: () => setAdding(true) });
      right.push({ label: h.readyCount < MIN_PLAYERS ? `Waiting for ${MIN_PLAYERS - h.readyCount} more` : "Start round", key: "Space", action: { type: "start" }, primary: true, disabled: h.readyCount < MIN_PLAYERS });
      break;
    case "question":
      left.push({ label: "Skip round", key: "K", action: { type: "skip" }, confirm: "Deal a new pair to everyone? Answers so far are thrown away." });
      if (allLocked) right.push({ label: "Reveal", key: "Space", action: { type: "reveal" }, primary: true });
      else right.push({ label: "Force reveal", key: "F", action: { type: "forceReveal" }, confirm: "Reveal now? Players who haven't locked in will show no answer." });
      break;
    case "reveal":
      right.push({ label: "Show imposter", key: "Space", action: { type: "showImposter" }, primary: true });
      break;
    case "imposter":
      if (!lastRound) left.push({ label: "End game", key: "E", action: { type: "end" }, confirm: "End the game and show the summary?" });
      right.push(lastRound
        ? { label: "End game", key: "Space", action: { type: "end" }, primary: true }
        : { label: "Next round", key: "Space", action: { type: "next" }, primary: true });
      break;
    case "gameover":
      left.push({ label: "Close room", key: "Q", action: () => { if (window.confirm("Close the room for everyone?")) { closeRoom(); setMode("home"); } } });
      right.push({ label: "New game", key: "Space", action: { type: "newGame" }, primary: true });
      break;
  }
  if (h.phase === "imposter" || h.phase === "lobby") left.push({ label: "Scores", key: "P", action: () => setScoresOpen(true) });
  if (h.phase === "lobby") left.push({ label: "Close room", key: "Q", action: () => { if (window.confirm("Close the room for everyone?")) { closeRoom(); setMode("home"); } } });

  // Keyboard: Space/Enter for the main step, letters for the rest.
  const buttons = [...left, ...right];
  const latest = useRef({ buttons, settingsOpen, adding, scoresOpen });
  latest.current = { buttons, settingsOpen, adding, scoresOpen };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { buttons, settingsOpen, adding, scoresOpen } = latest.current;
      if (settingsOpen || adding || e.metaKey || e.ctrlKey || e.altKey) return;
      if (scoresOpen) {
        if ([" ", "Enter", "Escape", "p", "P"].includes(e.key) && !(e.target as HTMLElement).closest("button")) { e.preventDefault(); setScoresOpen(false); }
        return;
      }
      if (e.key === "p" || e.key === "P") { e.preventDefault(); setScoresOpen(true); return; }
      if ((e.target as HTMLElement).closest("input, textarea, select, button, dialog")) {
        if (e.key === " " || e.key === "Enter") return; // let focused controls handle these
      }
      const key = e.key === " " || e.key === "Enter" ? "Space" : e.key.toUpperCase();
      if (key === "S" && latest.current) { e.preventDefault(); setSettingsOpen(true); return; }
      const b = buttons.find((x) => x.key === key);
      if (b) { e.preventDefault(); run(b); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const roomTag = <span className="tv-pill">Room <b>{h.code}</b></span>;

  return (
    <div className={`tv phase-${h.phase}`}>
      {status !== "ready" && (
        <div className="tv-status" role="status">
          {status === "starting" ? "Connecting…" : status === "reconnecting" ? "Reconnecting…" : error ?? "Offline"}
        </div>
      )}

      {h.phase === "imposter" && <div className="tv-stripe" aria-hidden="true" />}

      <header className="tv-top">
        <div className="row tv-top-left">
          <div className="tv-brand">Off Script</div>
          <span className="tv-mode"><TvIcon size={22} /> One TV</span>
          {h.phase === "gameover" ? <span className="tv-stage">Game over</span>
            : h.phase !== "lobby" ? <span className="tv-stage">Round {h.roundNumber}</span> : null}
        </div>
        <div className="row">
          {h.phase !== "lobby" && roomTag}
          <button className="tv-link" onClick={() => setSettingsOpen(true)}><Gear size={20} /> Settings <kbd>S</kbd></button>
        </div>
      </header>

      {h.notice && <p className="tv-notice" role="status">{h.notice}</p>}

      <main className="tv-main">
        {h.phase === "lobby" && (
          <div className="tv-lobby">
            <section className="tv-join block" aria-label="How to join">
              <p className="tv-label">Room code</p>
              <p className="tv-code" aria-label={`Room code ${h.code.split("").join(" ")}`}>{h.code}</p>
              <div className="tv-join-row">
                <Qr value={joinUrl} label={`QR code to join room ${h.code}`} className="tv-qr" />
                <div className="tv-join-help">
                  <p><b>Scan</b> with your phone camera</p>
                  <p>or go to <b className="tv-url">{displayUrl}</b>, pick Off Script and type the code</p>
                </div>
              </div>
            </section>
            <section className="tv-players">
              <div className="tv-players-head">
                <h1 className="tv-label">Players</h1>
                <span className="tv-count">{h.players.length} of {MAX_PLAYERS} · {MIN_PLAYERS} needed</span>
              </div>
              {h.players.length === 0
                ? <p className="tv-empty">Nobody yet. Scan the code to jump in.</p>
                : <PlayerGrid players={h.players} phase={h.phase} manage />}
              {adding && <AddName onDone={() => setAdding(false)} full={h.players.length >= MAX_PLAYERS} />}
              {h.readyCount < MIN_PLAYERS && (
                <p className="tv-hint">Need at least {MIN_PLAYERS} players with a phone to start ({h.readyCount} so far).</p>
              )}
            </section>
          </div>
        )}

        {h.phase === "question" && (
          <div className="tv-round">
            <h1 className="tv-huge">Answer on your phone</h1>
            <p className="tv-sub" role="status" aria-live="polite">{lockedCount} of {roundPlayers.length} locked in{h.votedCount ? ` · ${h.votedCount} voted` : ""}</p>
            <div className="tv-meter" aria-hidden="true"><div style={{ width: `${roundPlayers.length ? (lockedCount / roundPlayers.length) * 100 : 0}%` }} /></div>
            <PlayerGrid players={h.players} phase={h.phase} wide />
          </div>
        )}

        {h.phase === "reveal" && h.main && (
          <div className="tv-reveal">
            <div className="tv-band"><p className="tv-band-label">The question was</p><p className="tv-band-q">{h.main}</p></div>
            <p className="tv-sub" role="status" aria-live="polite">Argue it out, then vote on your phone · {h.votedCount} of {roundPlayers.length} voted</p>
            <div className="tv-meter" aria-hidden="true"><div style={{ width: `${roundPlayers.length ? (h.votedCount / roundPlayers.length) * 100 : 0}%` }} /></div>
          </div>
        )}

        {h.phase === "imposter" && h.imposterNames && (
          <div className="tv-imposter" role="status">
            <p className="tv-tag"><span aria-hidden="true">⚠</span> Imposter revealed</p>
            <p className="tv-imp-head">{h.imposterNames.length > 1 ? "The imposters were " : "The imposter was "}<span>{h.imposterNames.join(" & ")}</span></p>
            {h.jesterNames && h.jesterNames.length > 0 && <p className="tv-jesters">Jesters: <b>{h.jesterNames.join(", ")}</b></p>}
            <p className="tv-imp-q">Their question: <b>{h.decoy}</b> <span className="tv-imp-q2">· Everyone else: {h.main}</span></p>
            {h.votes && <VoteGrid h={h} />}
          </div>
        )}

        {h.phase === "gameover" && (
          <div className="tv-gameover">
            <section><h2 className="tv-h2">Scores</h2><ScoreBoard scores={h.scores} /></section>
            <section><h2 className="tv-h2">Rounds</h2><Summary h={h} /></section>
          </div>
        )}

        {h.phase !== "lobby" && h.phase !== "gameover" && h.players.some((p) => !p.inRound && p.claimed) && (
          <p className="tv-hint">Joining next round: {h.players.filter((p) => !p.inRound && p.claimed).map((p) => p.name).join(", ")}</p>
        )}
      </main>

      <footer className="tv-foot">
        <div className="row">
          {left.map((b) => <TvButton key={b.label} b={b} onClick={() => run(b)} />)}
        </div>
        {actionError && <p className="tv-error" role="alert">{actionError}</p>}
        <div className="row">
          {right.map((b) => <TvButton key={b.label} b={b} onClick={() => run(b)} />)}
          {h.phase === "question" && !allLocked && <span className="tv-wait">Waiting for everyone…</span>}
        </div>
      </footer>

      {settingsOpen && <SettingsDialog h={h} onClose={() => setSettingsOpen(false)} />}
      {scoresOpen && (
        <div className="tv-overlay" role="dialog" aria-label="Scores">
          <header className="tv-top"><div className="tv-brand">Scores</div><span className="tv-pill">Across all games in this room</span></header>
          <main className="tv-main"><ScoreBoard scores={h.scores} /></main>
          <footer className="tv-foot">
            <button className="tv-btn" onClick={() => { if (window.confirm("Reset everyone's score to 0?")) hostAction({ type: "resetScores" }); }}>Reset scores</button>
            <button className="tv-btn primary" onClick={() => setScoresOpen(false)}>Back <kbd>Space</kbd></button>
          </footer>
        </div>
      )}
    </div>
  );
}

function TvButton({ b, onClick }: { b: Btn; onClick: () => void }) {
  return (
    <button className={`tv-btn ${b.primary ? "primary" : ""}`} disabled={b.disabled} onClick={onClick} aria-keyshortcuts={b.key === "Space" ? "Space" : b.key}>
      {b.label} <kbd>{b.key}</kbd>
    </button>
  );
}

function PlayerGrid({ players, phase, manage, wide }: { players: HostPlayer[]; phase: HostView["phase"]; manage?: boolean; wide?: boolean }) {
  const shown = phase === "question" ? players.filter((p) => p.inRound) : players;
  const n = shown.length;
  const size = n <= 9 ? "l" : n <= 12 ? "m" : "s";
  const cols = wide ? (n <= 9 ? 3 : n <= 12 ? 4 : 5) : n <= 9 ? 3 : 4;
  return (
    <ul className={`tv-grid size-${size}`} style={{ ["--cols" as string]: cols }} aria-label="Players">
      {shown.map((p) => <PlayerTile key={p.id} p={p} index={players.indexOf(p)} phase={phase} manage={manage} />)}
    </ul>
  );
}

function PlayerTile({ p, index, phase, manage }: { p: HostPlayer; index: number; phase: HostView["phase"]; manage?: boolean }) {
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(p.name);
  const [err, setErr] = useState("");
  const act = (a: HostAction) => { const r = hostAction(a); setErr(r.ok ? "" : r.error); return r.ok; };
  const showTick = phase === "question";
  const status = !p.claimed ? "no phone yet" : !p.connected ? "offline" : "";

  return (
    <li className={`tv-tile ${showTick && p.locked ? "ok" : ""} ${!p.claimed ? "dim" : ""}`}>
      {renaming ? (
        <form className="tv-rename" onSubmit={(e) => { e.preventDefault(); if (act({ type: "rename", playerId: p.id, name })) setRenaming(false); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME * 2} autoFocus aria-label={`New name for ${p.name}`}
            onKeyDown={(e) => e.key === "Escape" && setRenaming(false)} />
          <button className="btn small primary">Save</button>
        </form>
      ) : (
        <button className="tv-tile-btn" disabled={!manage} onClick={() => setOpen(!open)} aria-expanded={manage ? open : undefined} aria-label={manage ? `${p.name}, options` : undefined}>
          <Avatar name={p.name} index={index} />
          <span className="tv-tile-name">{p.name}</span>
          {status && <span className="tv-tile-status">{status}</span>}
          {showTick && (p.locked ? <span className="tv-tick" aria-label="locked in">✓</span> : <span className="tv-wait-dots" aria-label="still answering">…</span>)}
        </button>
      )}
      {open && manage && !renaming && (
        <div className="tv-tile-menu">
          <button className="btn small" onClick={() => { setRenaming(true); setOpen(false); }}>Rename</button>
          {p.claimed && <button className="btn small" onClick={() => { if (window.confirm(`Sign ${p.name}'s phone out? Another phone can then join as ${p.name}.`)) act({ type: "kick", playerId: p.id }); setOpen(false); }}>Kick device</button>}
          <button className="btn small danger" onClick={() => { if (window.confirm(`Remove ${p.name}?`)) act({ type: "remove", playerId: p.id }); setOpen(false); }}>Remove</button>
        </div>
      )}
      {err && <p className="tv-error small">{err}</p>}
    </li>
  );
}

function AddName({ onDone, full }: { onDone: () => void; full: boolean }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  return (
    <form className="tv-add" onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim()) return onDone();
      const r = hostAction({ type: "addName", name });
      if (r.ok) setName(""); else setErr(r.error);
    }}>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={full ? "Room is full" : "Type a name, press Enter"} disabled={full}
        maxLength={MAX_NAME * 2} autoFocus aria-label="Add a player's name" onKeyDown={(e) => e.key === "Escape" && onDone()} />
      <button type="button" className="btn ghost" onClick={onDone}>Done</button>
      {err && <p className="tv-error small">{err}</p>}
    </form>
  );
}

function Summary({ h }: { h: HostView }) {
  if (h.history.length === 0) return <p className="tv-sub muted">No rounds were played.</p>;
  return (
    <div className="tv-summary">
      <table>
        <thead><tr><th scope="col">#</th><th scope="col">Everyone got</th><th scope="col">Imposter got</th><th scope="col">Imposter</th></tr></thead>
        <tbody>
          {h.history.map((r) => (
            <tr key={r.n}><td>{r.n}</td><td>{r.main}</td><td>{r.decoy}</td><td className="imp">{r.imposterNames.join(", ")}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SettingsDialog({ h, onClose }: { h: HostView; onClose: () => void }) {
  const s = h.settings;
  const [err, setErr] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const set = async (patch: Partial<Settings>) => { const r = await roomAction({ type: "settings", settings: patch }); setErr(r.ok ? "" : r.error); };
  const toggleCat = (id: string) => set({ categories: s.categories.includes(id) ? s.categories.filter((c) => c !== id) : [...s.categories, id] });

  return (
    <dialog ref={ref} className="dialog tv-dialog" onClose={onClose} aria-labelledby="settings-title">
      <h2 id="settings-title">Settings</h2>
      <div className="settings-grid">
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
        <label className="check"><input type="checkbox" checked={s.sound} onChange={(e) => set({ sound: e.target.checked })} /><span>Sound</span></label>
      </div>
      <fieldset className="cats">
        <legend>Categories</legend>
        {CATEGORIES.map((c) => (
          <label key={c.id} className="check"><input type="checkbox" checked={s.categories.includes(c.id)} onChange={() => toggleCat(c.id)} /><span>{c.label}</span></label>
        ))}
      </fieldset>
      {err && <p className="error" role="alert">{err}</p>}
      <p className="small muted">{h.bankSize} question pairs in the bank. Settings are saved on this laptop.</p>
      <div className="row end"><button className="btn primary" onClick={() => ref.current?.close()}>Done</button></div>
    </dialog>
  );
}

/** The TV plays the big moments for the room. */
function useTvSounds(h: HostView) {
  const last = useRef(h.phase);
  useEffect(() => {
    const prev = last.current;
    last.current = h.phase;
    if (prev === h.phase) return;
    if (h.phase === "question") play("deal", h.settings.sound);
    else if (h.phase === "reveal") play("reveal", h.settings.sound);
    else if (h.phase === "imposter") play("imposter", h.settings.sound);
  }, [h.phase, h.settings.sound]);
}

function VoteGrid({ h }: { h: HostView }) {
  const votes = h.votes ?? [];
  const caught = votes.filter((v) => v.point).length;
  const scored = h.imposterScored ?? [];
  const names = h.imposterNames ?? [];
  const summary = names.length > 1
    ? names.map((n, i) => `${n}: ${scored[i] ? "nobody caught them, +1" : "caught"}`).join(" · ")
    : scored[0] ? `Nobody caught ${names[0]} · +1 point for the imposter` : `${caught} caught ${names[0]} · no point for the imposter`;
  const jesterHits = votes.filter((v) => v.jesterPoint).map((v) => `${v.voter} +1`);
  const jesterLine = votes.some((v) => v.role === "jester") ? ` · Jester points: ${jesterHits.length ? jesterHits.join(", ") : "none"}` : "";
  return (
    <>
      <ul className="tv-votes" aria-label="Votes">
        {votes.map((v) => (
          <li key={v.voter} className={v.point ? "hit" : v.jesterPoint ? "jhit" : ""}>
            {(v.point || v.jesterPoint) && (
              <span className="tv-plus">
                {v.point && <span>+1</span>}
                {v.jesterPoint && <span className="tv-plus-j">+1</span>}
              </span>
            )}
            <span className="tv-voter">
              {v.voter}
              {v.role === "imposter" && <span className="tv-role imp">Imposter</span>}
              {v.role === "jester" && <span className="tv-role jest">Jester</span>}
            </span>
            <span className="tv-target">
              {v.target ? `voted ${v.target}` : "didn't vote"}
              {v.role === "jester" ? ` · ${v.received} vote${v.received === 1 ? "" : "s"}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="tv-sub">{summary}{jesterLine}</p>
    </>
  );
}

function ScoreBoard({ scores }: { scores: ScoreLine[] }) {
  if (!scores.length) return <p className="tv-sub muted">No players yet.</p>;
  let rank = 0, prev = -1;
  const rows = scores.map((s, i) => { if (s.score !== prev) { rank = i + 1; prev = s.score; } return { ...s, rank }; });
  return (
    <ol className="tv-board" style={{ ["--rows" as string]: Math.ceil(rows.length / 2) }}>
      {rows.map((s) => (
        <li key={s.id}>
          <span className="tv-rank">{s.rank}</span>
          <span className="tv-bname">{s.name}</span>
          <span className="tv-delta">{s.delta ? `+${s.delta}` : ""}</span>
          <span className="tv-total">{s.score}</span>
        </li>
      ))}
    </ol>
  );
}
