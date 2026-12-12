import { create } from "zustand";
import { hasSavedRoom, startHost } from "./net/host";
import { initPhone, loadSeat } from "./net/phone";

type Mode = "home" | "host" | "phone";

export const useMode = create<{ mode: Mode }>(() => ({
  mode: hasSavedRoom() ? "host" : loadSeat() ? "phone" : "home",
}));

export const setMode = (mode: Mode) => useMode.setState({ mode });

/** Called once at startup: a reloaded laptop takes its room back; a phone returns to its seat. */
export function initMode() {
  const { mode } = useMode.getState();
  if (mode === "host") startHost(true);
  else initPhone();
}
