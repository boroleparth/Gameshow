// Off Script played online: every device shows the shared table (left) and
// its own private part (right). The host plays too, with the controls in the top bar.
import { useEffect, useState } from "react";
import type { HostAction, HostView, MyResult, PlayerState, PlayerView, TableView, Voting } from "../../../shared/types";
import { MIN_PLAYERS } from "../../../shared/types";
import { lock as sendLock, vote as sendVote, leave } from "../../net/phone";
import { closeRoom, roomAction } from "../../net/host";
import { setMode } from "../../mode";
import { loadAnswer, saveAnswer } from "../../session";
import { useWakeLock } from "../../device";
import { unlockAudio } from "../../sound";
import { useScreenSounds } from "../../screens/PlayerScreen";
import { SettingsDialog } from "../../screens/HostScreen";
import { Avatar } from "../../components/Avatar";
import { Check, Copy, Gear, Globe, Mask } from "../../components/Icons";

type Table = TableView;

export function OnlineGame({ state, host, status }: { state: PlayerState; host?: HostView | null; status?: string | null }) {
  const { me, table, code } = state;
  const t = table!;
  const seat = (id: string) => Math.max(0, t.players.findIndex((p) => p.id === id));
  useWakeLock(me.kind === "question" || me.kind === "reveal");
  useScreenSounds(me, state.sound);

  if (t.phase === "lobby") return <Lobby t={t} me={me} code={code} host={host} status={status} seat={seat} myId={state.playerId} />;

  return (
    <div className={`og phase-${t.phase}`}>
      <TopBar t={t} code={code} host={host} />
      {status && <p className="og-status" role="status">{status}</p>}
      {t.notice && host && <p className="og-notice" role="status">{t.notice}</p>}
      <main className={`og-main ${t.phase === "question" ? "even" : ""}`}>
        <section className="og-shared" aria-label="Everyone sees">
          <Shared t={t} seat={seat} />
        </section>
        <section className={`og-private ${me.kind === "imposter" && me.youWereImposter ? "caught" : ""}`} aria-label="Only you see">
          <Private me={me} code={code} t={t} seat={seat} />
        </section>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------- top bar + host controls
interface Btn { label: string; action: HostAction | (() => void); primary?: boolean; disabled?: boolean; confirm?: string }

function hostButtons(h: HostView): Btn[] {
  const inRound = h.players.filter((p) => p.inRound);
  const allLocked = inRound.length > 0 && inRound.every((p) => p.locked);
  const lastRound = !!h.settings.rounds && h.roundNumber >= h.settings.rounds;
  switch (h.phase) {
    case "question":
      return [
        { label: "Skip", action: { type: "skip" }, confirm: "Deal a new pair to everyone? Answers so far are thrown away." },
        allLocked ? { label: "Reveal", action: { type: "reveal" }, primary: true }
          : { label: "Reveal now", action: { type: "forceReveal" }, primary: true, confirm: "Reveal now? Anyone who hasn't locked in shows no answer." },
      ];
    case "reveal": return [{ label: "Show imposter", action: { type: "showImposter" }, primary: true }];
    case "imposter":
      return lastRound ? [{ label: "Finish game", action: { type: "end" }, primary: true }]
        : [{ label: "End game", action: { type: "end" }, confirm: "End the game and show the summary?" }, { label: "Next round", action: { type: "next" }, primary: true }];
    case "gameover":
      return [
        { label: "Close room", action: () => { closeRoom(); setMode("home"); }, confirm: "Close the room for everyone?" },
        { label: "New game", action: { type: "newGame" }, primary: true },
      ];
    default: return [];
  }
}

function useRun() {
  const [error, setError] = useState("");
  const run = async (b: Btn) => {
    if (b.disabled) return;
    if (b.confirm && !window.confirm(b.confirm)) return;
    unlockAudio();
    if (typeof b.action === "function") return b.action();
    const r = await roomAction(b.action);
    setError(r.ok ? "" : r.error);
  };
  return { run, error };
}

function TopBar({ t, code, host }: { t: Table; code: string; host?: HostView | null }) {
  const { run, error } = useRun();
  const sub = t.phase === "gameover" ? "Game over" : `Round ${t.roundNumber}${t.rounds ? ` of ${t.rounds}` : ""}${t.phase === "imposter" ? " done" : ""}`;
  return (
    <header className="og-top">
      <span className="og-brand">Off Script</span>
      <span className="og-sub">{sub} · {code}</span>
      <span className="grow" />
      {error && <span className="error small" role="alert">{error}</span>}
      {host ? (
        <>
          <span className="tag accent">Host</span>
          {hostButtons(host).map((b) => <button key={b.label} className={`btn sm ${b.primary ? "primary" : "ghost"}`} disabled={b.disabled} onClick={() => run(b)}>{b.label}</button>)}
        </>
      ) : null}
    </header>
  );
}

// ---------------------------------------------------------------- lobby
function Lobby({ t, me, code, host, status, seat, myId }: { t: Table; me: PlayerView; code: string; host?: HostView | null; status?: string | null; seat: (id: string) => number; myId: string }) {
  const { run, error } = useRun();
  const [settings, setSettings] = useState(false);
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}${import.meta.env.BASE_URL}?room=${code}&game=offscript`;
  const hostName = t.players.find((p) => p.id === t.hostId)?.name ?? "the host";
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { window.prompt("Copy this link:", link); }
  };
  const players = (
    <ul className="og-players" aria-label="Players">
      {t.players.map((p) => (
        <li key={p.id} className={`pl ${p.id === myId ? "me" : ""} ${p.connected ? "" : "away"}`}>
          <Avatar name={p.name} index={seat(p.id)} />{p.name}{p.id === myId ? " (you)" : ""}
          {p.id === t.hostId && p.id !== myId && <span className="tag mini">host</span>}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="og phase-lobby">
      <header className="og-top">
        <span className="og-brand">Off Script</span>
        <span className="og-sub"><Globe size={18} /> Online{host ? "" : ` · ${code}`}</span>
        <span className="grow" />
        {host ? <span className="tag">You're the host</span>
          : <button className="btn sm ghost" onClick={() => { if (window.confirm("Leave the room?")) { leave(); setMode("home"); } }}>Leave</button>}
      </header>
      {status && <p className="og-status" role="status">{status}</p>}
      {host ? (
        <>
          <main className="og-lobby">
            <section className="block code-card">
              <span className="tag dark">Room code</span>
              <span className="code-big" aria-label={`Room code ${code.split("").join(" ")}`}>{code}</span>
              <span className="code-help">Friends pick Off Script and type this, or open your link.</span>
              <button className="btn primary sm" onClick={copy}><Copy size={18} /> {copied ? "Link copied" : "Copy invite link"}</button>
            </section>
            <section className="stack-sm">
              <div className="row between"><span className="tag">Players</span><span className="muted small">{t.players.length} of 20 · {MIN_PLAYERS} needed</span></div>
              {players}
            </section>
          </main>
          <footer className="og-foot">
            <button className="btn ghost sm" onClick={() => run({ label: "Close", action: () => { closeRoom(); setMode("home"); }, confirm: "Close the room for everyone?" })}>Close room</button>
            <button className="btn ghost sm" onClick={() => setSettings(true)}><Gear /> Settings</button>
            <button className="btn primary grow" disabled={host.readyCount < MIN_PLAYERS} onClick={() => run({ label: "Start", action: { type: "start" } })}>
              {host.readyCount < MIN_PLAYERS ? `Waiting for ${MIN_PLAYERS - host.readyCount} more` : "Start round"}
            </button>
          </footer>
          {error && <p className="error og-error" role="alert">{error}</p>}
          {settings && <SettingsDialog h={host} onClose={() => setSettings(false)} />}
        </>
      ) : (
        <main className="og-lobby guest">
          <section className="stack">
            <Avatar name={me.name} index={seat(myId)} size={72} />
            <h1 className="hub-title">You're in, <span>{me.name}</span></h1>
            <p className="muted">Hop on the call. {hostName} starts the first round.</p>
          </section>
          <section className="stack-sm"><span className="tag">{t.players.length} players</span>{players}</section>
        </main>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- shared side
const TILT = [-1.5, 1, -0.5, 1.5, -1, 0.5, -1.2, 0.8];

function Shared({ t, seat }: { t: Table; seat: (id: string) => number }) {
  if (t.phase === "question") {
    const inRound = t.players.filter((p) => p.inRound);
    const done = inRound.filter((p) => p.locked).length;
    return (
      <>
        <div className="row between"><span className="tag">Everyone</span><span className="strong small">{done} of {inRound.length} answered</span></div>
        <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={inRound.length} aria-valuenow={done} aria-label="Answers locked in"><span style={{ width: `${(done / Math.max(1, inRound.length)) * 100}%` }} /></div>
        <ul className="og-players">
          {inRound.map((p) => (
            <li key={p.id} className={`pl ${p.locked ? "done" : ""}`}>
              <Avatar name={p.name} index={seat(p.id)} />{p.name}
              <span className="pl-end">{p.locked ? <><Check /><span className="sr-only"> answered</span></> : "typing…"}</span>
            </li>
          ))}
        </ul>
        <p className="muted small push-down">Answers stay hidden until the host reveals.</p>
      </>
    );
  }
  if (t.phase === "reveal") {
    return (
      <>
        <div className="block q-band" role="status"><span className="band-label">The real question</span><span className="band-q">{t.main}</span></div>
        <ul className="answers">
          {t.answers!.map((a, i) => (
            <li key={a.id} className="answer-card" style={{ transform: `rotate(${TILT[i % TILT.length]}deg)` }}>
              <Avatar name={a.name} index={seat(a.id)} />
              <span className="answer-text"><span className="answer-name">{a.name}</span><span className={a.answer ? "" : "muted-dark"}>{a.answer ?? "no answer"}</span></span>
            </li>
          ))}
        </ul>
        <p className="muted small push-down">Argue on the call. {t.votedCount} of {t.answers!.length} have voted.</p>
      </>
    );
  }
  if (t.phase === "imposter") {
    const many = t.imposterNames!.length > 1;
    return (
      <>
        <span className="tag">{many ? "The imposters were" : "The imposter was"}</span>
        <div className="block imposter-badge"><Mask /><span>{t.imposterNames!.join(" and ")}</span></div>
        <p className="small">{many ? "Their" : "Their"} question: <b className="hl">{t.decoy}</b></p>
        <ul className="vote-lines">
          {t.votes!.map((v) => (
            <li key={v.voter}><span className="muted">{v.voter}</span> → {v.target ?? <span className="muted">no vote</span>}{v.point && <b className="plus"> +1</b>}</li>
          ))}
        </ul>
      </>
    );
  }
  // game over: scores
  const ranked = [...t.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return (
    <>
      <span className="tag">Final scores · {t.history?.length ?? 0} rounds</span>
      <ol className="scores">
        {ranked.map((p, i) => (
          <li key={p.id} className={i === 0 ? "top" : ""}><span className="rank">{i + 1}</span><Avatar name={p.name} index={seat(p.id)} /><span className="grow">{p.name}</span><b>{p.score}</b></li>
        ))}
      </ol>
    </>
  );
}

// ---------------------------------------------------------------- private side
function Private({ me, code, t, seat }: { me: PlayerView; code: string; t: Table; seat: (id: string) => number }) {
  switch (me.kind) {
    case "lobby":
    case "waiting":
      return <><span className="tag">Only you</span><h2 className="big">You're in next round</h2><p className="muted">You joined mid-round. Watch this one, then you're dealt in.</p></>;
    case "gameover":
      return <><span className="tag">Only you</span><h2 className="big">Thanks for playing!</h2><p className="muted">{t.hostId ? "The host can start a new game." : ""}</p></>;
    case "question":
      return me.locked
        ? <Locked me={me} code={code} seat={seat} />
        : <Answer key={me.roundId} me={me} code={code} />;
    case "reveal":
      return (
        <>
          <span className="tag">Only you · who's the imposter?</span>
          <VoteGrid roundId={me.roundId} voting={me.voting} seat={seat} />
          <p className="muted small">Change your vote until the host shows the imposter.</p>
        </>
      );
    case "imposter":
      return <Result me={me} />;
  }
}

function Answer({ me, code }: { me: Extract<PlayerView, { kind: "question" }>; code: string }) {
  const [text, setText] = useState(() => loadAnswer(code, me.roundId));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const answer = text.trim();
    if (!answer || busy) return;
    saveAnswer(code, me.roundId, answer);
    setBusy(true);
    const r = await sendLock(me.roundId, answer);
    setBusy(false);
    if (!r.ok) setError(r.error);
  };
  return (
    <form className="stack-sm" onSubmit={submit}>
      <span className="tag">Only you</span>
      <h2 className="block q-card" tabIndex={-1} aria-live="polite">{me.question}</h2>
      <label className="sr-only" htmlFor="answer">Your answer</label>
      <input id="answer" className="answer-input" value={text} maxLength={me.answerLength} autoFocus autoComplete="off"
        onChange={(e) => { setText(e.target.value); saveAnswer(code, me.roundId, e.target.value); }} placeholder="Your answer" aria-describedby="answer-count" />
      <div className="row">
        <button className="btn primary grow" disabled={!text.trim() || busy}>Lock in</button>
        <span id="answer-count" className="muted small">{text.length} / {me.answerLength}</span>
      </div>
      {error ? <p className="error small" role="alert">{error}</p> : <p className="muted small">Everyone sees your answer at Reveal.</p>}
    </form>
  );
}

function Locked({ me, code, seat }: { me: Extract<PlayerView, { kind: "question" }>; code: string; seat: (id: string) => number }) {
  const mine = loadAnswer(code, me.roundId);
  return (
    <>
      <span className="tag">Only you · locked in</span>
      <p className="small muted">{me.question}</p>
      {mine && <p className="locked-answer">{mine}</p>}
      {me.voting && <><span className="tag">Vote early, if you like</span><VoteGrid roundId={me.roundId} voting={me.voting} seat={seat} /></>}
    </>
  );
}

function VoteGrid({ roundId, voting, seat }: { roundId: string; voting: Voting; seat: (id: string) => number }) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const chosen = pending ?? voting.myVote;
  useEffect(() => { setPending(null); }, [voting.myVote]);
  const pick = async (id: string) => {
    setPending(id);
    setError("");
    const r = await sendVote(roundId, id);
    if (!r.ok) { setPending(null); setError(r.error); }
  };
  return (
    <>
      <div className="vote-grid2" role="radiogroup" aria-label="Vote for the imposter">
        {voting.options.map((o) => (
          <button key={o.id} role="radio" aria-checked={chosen === o.id} className={`pl vote ${chosen === o.id ? "sel" : ""}`} onClick={() => pick(o.id)}>
            <Avatar name={o.name} index={seat(o.id)} />{o.name}
          </button>
        ))}
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
    </>
  );
}

function Result({ me }: { me: Extract<PlayerView, { kind: "imposter" }> }) {
  const r: MyResult = me.result;
  const right = r.votedFor !== null && me.imposterNames.includes(r.votedFor);
  const title = me.youWereImposter
    ? (r.caughtBy === 0 ? "Nobody caught you!" : `${r.caughtBy} ${r.caughtBy === 1 ? "person" : "people"} caught you`)
    : right ? "You caught them!" : r.votedFor ? `You voted for ${r.votedFor}` : "You didn't vote";
  return (
    <div className="stack-sm" role="status">
      <span className="tag">{me.youWereImposter ? "You were the imposter" : "Only you"}</span>
      <h2 className="big">{title}</h2>
      {me.youWereImposter && <p className="small">Your question was: <b>{me.decoy}</b></p>}
      <div className="row">
        <div className={`block stat ${r.points ? "good" : ""}`}><b>+{r.points}</b><span>this round</span></div>
        <div className="block stat light"><b>{r.total}</b><span>total</span></div>
      </div>
    </div>
  );
}
