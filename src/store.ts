import { create } from "zustand";
import type { ClientState } from "../shared/types";
import { socket } from "./socket";
import { clearSession, loadSession, type Session } from "./session";

interface Store {
  connected: boolean;
  resuming: boolean;
  state: ClientState | null;
  message: string | null; // shown on the home screen (room ended, removed…)
  setMessage: (m: string | null) => void;
  leave: (message?: string) => void;
}

export const useStore = create<Store>((set) => ({
  connected: false,
  resuming: !!loadSession(),
  state: null,
  message: null,
  setMessage: (message) => set({ message }),
  leave: (message) => {
    clearSession();
    set({ state: null, resuming: false, message: message ?? null });
  },
}));

function resume() {
  const s: Session | null = loadSession();
  if (!s) { useStore.setState({ resuming: false }); return; }
  useStore.setState({ resuming: true });
  const done = (r: { ok: boolean; error?: string }) => {
    if (r.ok) useStore.setState({ resuming: false });
    else useStore.getState().leave(r.error);
  };
  if (s.role === "host") socket.emit("host:resume", { code: s.code, hostToken: s.hostToken }, done);
  else socket.emit("player:resume", { code: s.code, playerId: s.playerId, token: s.token }, done);
}

socket.on("connect", () => { useStore.setState({ connected: true }); resume(); });
socket.on("disconnect", () => useStore.setState({ connected: false }));
socket.on("state", (state) => useStore.setState({ state }));
socket.on("ended", ({ reason }) => useStore.getState().leave(reason));
socket.on("kicked", ({ reason }) => useStore.getState().leave(reason));
