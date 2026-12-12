import { io, type Socket } from "socket.io-client";
import type { Ack, ClientToServer, HostAction, ServerToClient } from "../shared/types";

// Same origin by default (the server also serves the app). Set VITE_SERVER_URL
// when the app is hosted separately, e.g. on Netlify with the server on Render.
const url = import.meta.env.VITE_SERVER_URL || undefined;

export const socket: Socket<ServerToClient, ClientToServer> = io(url, {
  transports: ["websocket", "polling"],
  reconnectionDelay: 500,
  reconnectionDelayMax: 3000,
});

export function hostAction(a: HostAction): Promise<Ack> {
  return new Promise((resolve) => {
    if (!socket.connected) return resolve({ ok: false, error: "Not connected. Reconnecting…" });
    socket.timeout(8000).emit("host:action", a, (err: Error | null, r: Ack) =>
      resolve(err ? { ok: false, error: "The server didn't answer. Try again." } : r));
  });
}

/** Promise wrapper with a timeout for any acked event. */
export function call<T>(fn: (cb: (r: T) => void) => void): Promise<T | { ok: false; error: string }> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ ok: false, error: "The server didn't answer. Check your connection." }), 8000);
    fn((r) => { clearTimeout(t); resolve(r); });
  });
}
