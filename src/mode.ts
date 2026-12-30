import { create } from "zustand";
import { hasSavedRoom, shouldAutoResume, startHost, useHost } from "./net/host";
import { initPhone, loadSeat, usePhone } from "./net/phone";
import { hasLocalGame } from "./games/glint/Local";
import { setUpdateGate, startUpdateChecks, tryUpdate, noteLaptopVersion } from "./update";

type Mode = "home" | "host" | "phone" | "local";

export const useMode = create<{ mode: Mode }>(() => ({
  // A laptop with a room still saved only jumps back into it mid-game; otherwise it
  // starts at the game picker, which offers the room back.
  mode: shouldAutoResume() ? "host" : hasSavedRoom() ? (hasLocalGame() ? "local" : "home") : loadSeat() ? "phone" : hasLocalGame() ? "local" : "home",
}));

export const setMode = (mode: Mode) => useMode.setState({ mode });

/** Poor Taste: a reload mid-round would lose the cards someone is choosing. */
const tasteRoundOn = () => { const p = usePhone.getState().state?.taste?.phase; return p === "choose" || p === "judge"; };

/** Called once at startup: a reloaded laptop takes its room back; a phone returns to its seat. */
export function initMode() {
  const { mode } = useMode.getState();
  if (mode === "host") startHost(true);
  else if (mode !== "local") initPhone();

  // Updates wait for a safe moment: the laptop never reloads mid-question or
  // mid-reveal, and a phone never reloads while its player is typing an answer.
  setUpdateGate(() => {
    const m = useMode.getState().mode;
    if (m === "host") {
      if (tasteRoundOn()) return false;
      const phase = useHost.getState().view?.phase;
      const me = usePhone.getState().state?.me; // online: the host is typing an answer too
      return (!phase || phase === "lobby" || phase === "imposter" || phase === "gameover") && !(me?.kind === "question" && !me.locked);
    }
    if (tasteRoundOn()) return false;
    const me = usePhone.getState().state?.me;
    return !(me?.kind === "question" && !me.locked);
  });
  useHost.subscribe(() => tryUpdate());
  usePhone.subscribe((s, prev) => {
    if (s.state?.v !== prev.state?.v) noteLaptopVersion(s.state?.v);
    tryUpdate();
  });
  startUpdateChecks();
}
