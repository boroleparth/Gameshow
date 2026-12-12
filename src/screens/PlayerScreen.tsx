import { useEffect, useRef, useState } from "react";
import type { Ack, PlayerView } from "../../shared/types";
import { socket, call } from "../socket";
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
      return <Waiting name={me.name} title="Thanks for playing" text="The host can start a new game from their phone." />;
    case "question":
      return locked
        ? <AnswerFull name={me.name} answer={loadAnswer(code, roundId)} />
        : <Question key={roundId} me={me} code={code} />;
    case "reveal":
      return (
        <div className="screen reveal">
          <div className="reveal-band" role="status" aria-live="polite">
            <span className="band-label">The question was</span>
            <span className="band-q">{me.main}</span>
          </div>
          <AnswerFull name={me.name} answer={locked ? loadAnswer(code, roundId) : ""} empty="No answer locked in" />
        </div>
      );
    case "imposter":
      return me.youWereImposter ? (
        <div className="screen imposter-you" role="alert">
          <p className="corner-name">{me.name}</p>
          <div className="imposter-icon" aria-hidden="true">🕵️</div>
          <h1 className="imposter-title">You were the imposter</h1>
          <p className="imposter-q"><span className="small">Your question was</span><br />{me.decoy}</p>
          {me.imposterNames.length > 1 && <p className="small">Imposters: {me.imposterNames.join(" and ")}</p>}
        </div>
      ) : (
        <div className="screen imposter-crew" role="status">
          <p className="corner-name">{me.name}</p>
          <p className="small">{me.imposterNames.length > 1 ? "The imposters were" : "The imposter was"}</p>
          <h1 className="crew-title"><span aria-hidden="true">🕵️ </span>{me.imposterNames.join(" and ")}</h1>
          <p className="crew-q"><span className="small">Their question:</span> {me.decoy}</p>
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
    const r = await call<Ack>((cb) => socket.emit("player:lock", { roundId: me.roundId }, cb));
    setBusy(false);
    if (!r.ok) setError(r.error);
  };

  return (
    <form className="screen question" onSubmit={lock}>
      <div className="question-text">
        <p className="corner-name static">{me.name}</p>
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
