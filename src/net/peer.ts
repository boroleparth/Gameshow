import Peer, { type PeerOptions } from "peerjs";

// By default phones find the laptop through PeerJS's free public broker, then
// talk to it directly. Set VITE_PEER_HOST (and _PORT, _PATH, _SECURE) to use
// your own PeerServer instead, as the tests do.
const env = import.meta.env;
export const peerOptions: PeerOptions = {
  ...(env.VITE_PEER_HOST
    ? {
        host: env.VITE_PEER_HOST,
        port: Number(env.VITE_PEER_PORT || 443),
        path: env.VITE_PEER_PATH || "/",
        secure: (env.VITE_PEER_SECURE ?? "true") !== "false",
      }
    : {}),
  config: {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
      { urls: "stun:stun.cloudflare.com:3478" },
    ],
  },
  debug: 0,
};

export function newPeer(id?: string): Peer {
  return id ? new Peer(id, peerOptions) : new Peer(peerOptions);
}

export type { Peer };
