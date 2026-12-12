// Connections through the Off Script relay (a Cloudflare Worker). Every device
// keeps one WebSocket to the relay, which works on any network.
const RELAY = (import.meta.env.VITE_RELAY_URL ?? "").replace(/\/$/, "");
export const relayEnabled = !!RELAY;

const CLOSE_NO_HOST = 4004;
const CLOSE_TAKEN = 4009;
const CLOSE_REPLACED = 4010;
const CLOSE_FULL = 4029;

// ---------------------------------------------------------------- laptop side
export interface RelayLink { id: string; send(m: unknown): void; close(): void }

export interface RelayHostHandlers {
  open(link: RelayLink): void;
  message(linkId: string, data: unknown): void;
  closed(linkId: string): void;
  status(s: "ready" | "reconnecting" | "offline"): void;
  taken(): void; // another laptop owns this code
  replaced(): void; // this room was opened in another tab
}

/** Keeps the laptop attached to its room on the relay, reconnecting as needed. */
export class RelayHost {
  private ws: WebSocket | null = null;
  private stopped = false;
  private attempt = 0;

  constructor(private code: string, private key: string, private h: RelayHostHandlers) {
    this.connect();
  }

  private connect() {
    if (this.stopped) return;
    const ws = new WebSocket(`${RELAY}/room/${this.code}/host?key=${encodeURIComponent(this.key)}`);
    this.ws = ws;
    const links = new Set<string>();
    ws.onopen = () => { this.attempt = 0; this.h.status("ready"); };
    ws.onmessage = (ev) => {
      let f: { k?: string; link?: string; data?: string };
      try { f = JSON.parse(String(ev.data)); } catch { return; }
      if (!f.link) return;
      const link = f.link;
      if (f.k === "open") {
        links.add(link);
        this.h.open({
          id: link,
          send: (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ k: "send", link, data: JSON.stringify(m) })); },
          close: () => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ k: "close", link })); },
        });
      } else if (f.k === "msg" && typeof f.data === "string") {
        let data: unknown;
        try { data = JSON.parse(f.data); } catch { return; }
        this.h.message(link, data);
      } else if (f.k === "close") {
        links.delete(link);
        this.h.closed(link);
      }
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      for (const l of links) this.h.closed(l);
      links.clear();
      if (this.stopped) return;
      if (ev.code === CLOSE_TAKEN) return this.h.taken();
      if (ev.code === CLOSE_REPLACED) { this.stopped = true; return this.h.replaced(); }
      this.attempt++;
      this.h.status(this.attempt > 3 ? "offline" : "reconnecting");
      setTimeout(() => this.connect(), Math.min(500 * this.attempt, 5000));
    };
  }

  stop() {
    this.stopped = true;
    this.ws?.close(1000);
  }
}

// ---------------------------------------------------------------- phone side
export interface PhoneLink {
  readonly open: boolean;
  send(m: unknown): void;
  close(): void;
  onData(cb: (d: unknown) => void): void;
  onClose(cb: () => void): void;
}

/** Opens a phone's connection to a room. Rejects with "broker", "no-room" or "full". */
export function dialRelay(code: string): Promise<PhoneLink> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${RELAY}/room/${code}/phone`);
    let ready = false;
    let dataCb: (d: unknown) => void = () => {};
    let closeCb: () => void = () => {};
    const timer = setTimeout(() => { if (!ready) { ws.close(); reject(new Error("broker")); } }, 10000);
    const link: PhoneLink = {
      get open() { return ws.readyState === WebSocket.OPEN && ready; },
      send: (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); },
      close: () => ws.close(1000),
      onData: (cb) => { dataCb = cb; },
      onClose: (cb) => { closeCb = cb; },
    };
    ws.onmessage = (ev) => {
      let m: { t?: string };
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (!ready) {
        if (m?.t === "hello") { ready = true; clearTimeout(timer); resolve(link); }
        return;
      }
      dataCb(m);
    };
    ws.onclose = (ev) => {
      clearTimeout(timer);
      if (!ready) {
        reject(new Error(ev.code === CLOSE_NO_HOST ? "no-room" : ev.code === CLOSE_FULL ? "full" : "broker"));
        return;
      }
      ready = false;
      closeCb();
    };
  });
}
