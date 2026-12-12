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
      { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
      { urls: "stun:stun.cloudflare.com:3478" },
      ...turnServers(),
    ],
  },
  debug: 0,
};

/**
 * Optional relay (TURN) for networks that block direct links, e.g. a phone on
 * mobile data. Set at build time: VITE_TURN_URLS (comma-separated),
 * VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL.
 */
function turnServers(): RTCIceServer[] {
  const urls = (env.VITE_TURN_URLS ?? "").split(",").map((s: string) => s.trim()).filter(Boolean);
  if (!urls.length) return [];
  return [{ urls, username: env.VITE_TURN_USERNAME, credential: env.VITE_TURN_CREDENTIAL }];
}

export function newPeer(id?: string): Peer {
  return id ? new Peer(id, peerOptions) : new Peer(peerOptions);
}

export type { Peer };
