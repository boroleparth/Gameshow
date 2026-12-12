import { useEffect, useRef, useState } from "react";
import type { MyResult, PlayerView, Voting } from "../../shared/types";
import { lock as sendLock, vote as sendVote } from "../net/phone";
import { loadAnswer, saveAnswer } from "../session";
import { FitText } from "../components/FitText";
import { useWakeLock } from "../device";
import { play } from "../sound";

/** Everything a player's phone shows. Crew and imposter screens are identical until Show imposter. */
export function PlayerScreen({ me, code, sound }: { me: PlayerView; code: string; sound: boolean }) {
  const roundId = "roundId" in me ? me.roundId : "";
  const locked = "locked" in me ? me.locked : false;
  useWakeLock(me.kind === "question" || me.kind === "reveal");
  useScreenSounds(me, sound);

  switch (me.kind) {
    case "lobby":
      return <Waiting name={me.name} title="You're in!" text="Wait for the host to start the round." />;
    case "waiting":
      return <Waiting name={me.name} title="Next round starts soon" text="You'll be dealt in when the host starts the next round." />;
    case "gameover":
      return <Waiting name={me.name} title="Thanks for playing" text="The host can start a new game from the TV." />;
    case "question":
      if (!locked) return <Question key={roundId} me={me} code={code} />;
      return (
        <Pager key={roundId} voted={me.voting?.myVote ? nameOf(me.voting, me.voting.myVote) : null}
          answer={<AnswerFull name={me.name} answer={loadAnswer(code, roundId)} />}
          vote={me.voting && <VotePage roundId={roundId} voting={me.voting} label="Your question" question={me.question} myId={null} name={me.name} />}
        />
      );
    case "reveal":
      return (
        <Pager key={roundId} voted={me.voting.myVote ? nameOf(me.voting, me.voting.myVote) : null}
          answer={
            <div className="screen reveal">
              <div className="reveal-band" role="status" aria-live="polite">
                <span className="band-label">The question was</span>
                <span className="band-q">{me.main}</span>
              </div>
              <AnswerFull name={me.name} answer={locked ? loadAnswer(code, roundId) : ""} empty="No answer locked in" />
            </div>
          }
          vote={<VotePage roundId={roundId} voting={me.voting} label="The question was" question={me.main} myId={null} name={me.name} />}
        />
      );
    case "imposter":
      return me.youWereImposter ? (
        <div className="screen imposter-you" role="alert">
          <p className="corner-name">{me.name}</p>
          <div className="imposter-icon" aria-hidden="true">🕵️</div>
          <h1 className="imposter-title">You were the imposter</h1>
          <p className="imposter-q"><span className="small">Your question was</span><br />{me.decoy}</p>
          {me.imposterNames.length > 1 && <p className="small">Imposters: {me.imposterNames.join(" and ")}</p>}
          <ImposterPoints r={me.result} />
        </div>
      ) : (
        <div className="screen imposter-crew" role="status">
          <p className="corner-name">{me.name}</p>
          <p className="small">{me.imposterNames.length > 1 ? "The imposters were" : "The imposter was"}</p>
          <h1 className="crew-title"><span aria-hidden="true">🕵️ </span>{me.imposterNames.join(" and ")}</h1>
          <p className="crew-q"><span className="small">Their question:</span> {me.decoy}</p>
          {me.youWereJester ? <JesterPoints r={me.result} imposters={me.imposterNames} /> : <CrewPoints r={me.result} imposters={me.imposterNames} />}
        </div>
      );
  }
}

function Waiting({ name, title, text }: { name: string; title: string; text: string }) {
  return (
    <div className="screen waiting">
      <p className="corner-name">{name}</p>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
    </div>
  );
}

function AnswerFull({ name, answer, empty = "Answer saved on another phone" }: { name: string; answer: string; empty?: string }) {
  return (
    <div className="screen answer-full">
      <p className="corner-name">{name}</p>
      {answer ? <FitText text={answer} className="answer-fit" /> : <p className="answer-empty muted">{empty}</p>}
    </div>
  );
}

function Question({ me, code }: { me: Extract<PlayerView, { kind: "question" }>; code: string }) {
  const [text, setText] = useState(() => loadAnswer(code, me.roundId));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => { heading.current?.focus(); }, []); // announce the question to screen readers

  const lock = async (e: React.FormEvent) => {
    e.preventDefault();
    const answer = text.trim();
    if (!answer || busy) return;
    saveAnswer(code, me.roundId, answer);
    setBusy(true);
    const r = await sendLock(me.roundId);
    setBusy(false);
    if (!r.ok) setError(r.error);
  };

  return (
    <form className="screen question" onSubmit={lock}>
      <div className="question-text">
        <p className="corner-name static">{me.name}</p>
        {me.jester && <p className="jester-badge"><span aria-hidden="true">🃏</span> You're a jester: get people to vote for you</p>}
        <h1 ref={heading} tabIndex={-1} aria-live="polite">{me.question}</h1>
      </div>
      <div className="question-answer">
        <label className="field">
          <span>Your answer</span>
          <textarea
            value={text} maxLength={me.answerLength} rows={3} autoFocus
            onChange={(e) => { setText(e.target.value); saveAnswer(code, me.roundId, e.target.value); }}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); lock(e); } }}
            aria-describedby="answer-count"
          />
          <span id="answer-count" className="small muted">{text.length} / {me.answerLength}</span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary big" disabled={!text.trim() || busy}>Lock in</button>
        <p className="small muted">You can't change it after locking in.</p>
      </div>
    </form>
  );
}

/** Plays a sound when this phone moves to a new screen. */
function useScreenSounds(me: PlayerView, sound: boolean) {
  const last = useRef<string>("");
  const key = `${me.kind}:${"roundId" in me ? me.roundId : ""}:${"locked" in me && me.kind === "question" ? me.locked : ""}`;
  useEffect(() => {
    const prev = last.current;
    last.current = key;
    if (!prev || prev === key) return;
    if (me.kind === "question" && !me.locked) play("deal", sound);
    else if (me.kind === "question" && me.locked) play("lock", sound);
    else if (me.kind === "reveal") play("reveal", sound);
    else if (me.kind === "imposter") play(me.youWereImposter ? "imposter" : "crew", sound);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

const nameOf = (v: Voting, id: string) => v.options.find((o) => o.id === id)?.name ?? "";

/** Two pages side by side: hold your answer up, or swipe across to vote. */
function Pager({ answer, vote, voted }: { answer: React.ReactNode; vote: React.ReactNode | undefined; voted: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const go = (i: number) => {
    const el = ref.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea")) return;
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!vote) return <>{answer}</>;
  return (
    <div className="pager-wrap">
      <div className="pager" ref={ref} onScroll={(e) => {
        const el = e.currentTarget;
        setPage(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
      }}>
        <section className="page" aria-label="Your answer" aria-hidden={page !== 0}>{answer}</section>
        <section className="page" aria-label="Vote" aria-hidden={page !== 1}>{vote}</section>
      </div>
      <div className="pager-dots">
        <button aria-label="Show your answer" aria-current={page === 0} className={page === 0 ? "on" : ""} onClick={() => go(0)} />
        <button aria-label="Show voting" aria-current={page === 1} className={page === 1 ? "on" : ""} onClick={() => go(1)} />
      </div>
      {page === 0 && (
        <button className="pager-hint" onClick={() => go(1)}>{voted ? `Voted: ${voted} ✓` : "Swipe to vote →"}</button>
      )}
    </div>
  );
}

function VotePage({ roundId, voting, label, question, name }: { roundId: string; voting: Voting; label: string; question: string; myId: string | null; name: string }) {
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
    <div className="screen vote-screen">
      <div className="reveal-band">
        <span className="band-label">{label}</span>
        <span className="band-q">{question}</span>
      </div>
      <div className="vote-body">
        <h2 className="vote-title">Who's the imposter?</h2>
        <div className="vote-grid" role="radiogroup" aria-label="Vote for the imposter">
          {voting.options.map((o) => (
            <button key={o.id} role="radio" aria-checked={chosen === o.id} className={`vote-btn ${chosen === o.id ? "sel" : ""}`} onClick={() => pick(o.id)}>
              {o.name}{o.name === name ? " (you)" : ""}{chosen === o.id ? " ✓" : ""}
            </button>
          ))}
        </div>
        {error ? <p className="error" role="alert">{error}</p> : <p className="small muted">You can change your vote until the host shows the imposter.</p>}
      </div>
    </div>
  );
}

function CrewPoints({ r, imposters }: { r: MyResult; imposters: string[] }) {
  const right = r.votedFor !== null && imposters.includes(r.votedFor);
  return (
    <div className="points-line">
      <p>{r.votedFor ? `You voted for ${r.votedFor}` : "You didn't vote"}</p>
      <p className={`pts ${right ? "" : "zero"}`}>{right ? "+1 point" : "No point"} · {r.total} total</p>
    </div>
  );
}

function ImposterPoints({ r }: { r: MyResult }) {
  return (
    <div className="points-line">
      <p className="pts on-red">
        {r.caughtBy === 0 ? "Nobody caught you · +1 point" : `${r.caughtBy} ${r.caughtBy === 1 ? "person" : "people"} caught you · no point`} · {r.total} total
      </p>
    </div>
  );
}

function JesterPoints({ r, imposters }: { r: MyResult; imposters: string[] }) {
  const caught = r.votedFor !== null && imposters.includes(r.votedFor);
  return (
    <div className="points-line">
      <p className="jester-badge"><span aria-hidden="true">🃏</span> You were a jester</p>
      <p>
        {r.votesForMe === 0 ? "Nobody fell for it" : `${r.votesForMe} ${r.votesForMe === 1 ? "person" : "people"} voted for you`}
        {caught ? ` · and you caught ${r.votedFor}` : ""}
      </p>
      <p className={`pts ${r.points ? "" : "zero"}`}>{r.points ? `+${r.points} point${r.points > 1 ? "s" : ""}` : "No point"} · {r.total} total</p>
    </div>
  );
}
