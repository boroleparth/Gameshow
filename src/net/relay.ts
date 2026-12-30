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
  private retry: ReturnType<typeof setTimeout> | undefined;
  private down: (code: number) => void = () => {};
  private pingBy = 0;       // when the relay's answer is due; 0 = not waiting for one
  private nextPing = 0;
  private lastTick = Date.now();
  private answers = false;  // this relay has answered a ping (an older one never does)
  private timer = setInterval(() => this.tick(), 1000);
  private wake = () => { if (document.visibilityState === "visible") this.checkNow(); };

  constructor(private code: string, private key: string, private h: RelayHostHandlers) {
    this.connect();
    document.addEventListener("visibilitychange", this.wake);
    window.addEventListener("online", this.wake);
  }

  /** A connection can die without the browser noticing, so ask the relay to answer every few seconds. */
  private tick() {
    const now = Date.now();
    if (now - this.lastTick > 5000) { this.pingBy = this.ws?.readyState === WebSocket.CONNECTING ? now + 10_000 : 0; this.nextPing = 0; } // this page was asleep: ask afresh
    this.lastTick = now;
    if (this.pingBy) { if (now > this.pingBy && (this.answers || this.ws?.readyState === WebSocket.CONNECTING)) this.down(0); }
    else if (now >= this.nextPing && this.ws?.readyState === WebSocket.OPEN) this.ping(6000);
  }
  private ping(within: number) { this.pingBy = Date.now() + within; this.ws!.send("ping"); }
  private checkNow() {
    if (this.ws?.readyState === WebSocket.OPEN) this.ping(3000);
    else if (this.retry) this.connect();
  }

  private connect() {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = undefined;
    this.pingBy = Date.now() + 10_000; // give up on a connection that never opens
    const ws = new WebSocket(`${RELAY}/room/${this.code}/host?key=${encodeURIComponent(this.key)}`);
    this.ws = ws;
    const links = new Set<string>();
    ws.onopen = () => { this.attempt = 0; this.pingBy = 0; this.nextPing = 0; this.h.status("ready"); };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      if (ev.data === "pong") { this.answers = true; this.pingBy = 0; this.nextPing = Date.now() + 4000; return; }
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
    this.down = (code) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.pingBy = 0;
      ws.close();
      for (const l of links) this.h.closed(l);
      links.clear();
      if (this.stopped) return;
      if (code === CLOSE_TAKEN) return this.h.taken();
      if (code === CLOSE_REPLACED) { this.stop(); return this.h.replaced(); }
      this.attempt++;
      this.h.status(this.attempt > 3 ? "offline" : "reconnecting");
      this.retry = setTimeout(() => this.connect(), Math.min(500 * this.attempt, 5000));
    };
    const down = this.down;
    ws.onclose = (ev) => down(ev.code);
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    document.removeEventListener("visibilitychange", this.wake);
    window.removeEventListener("online", this.wake);
    this.ws?.close(1000);
  }
}

// ---------------------------------------------------------------- phone side
export interface PhoneLink {
  /** The relay runs this room itself: no other player's device is needed. */
  readonly server?: boolean;
  readonly open: boolean;
  send(m: unknown): void;
  close(): void;
  onData(cb: (d: unknown) => void): void;
  onClose(cb: () => void): void;
}

/** Opens a player's connection to a room, or, with create, to a new one. Rejects with "broker", "no-room", "full" or "taken". */
export function dialRelay(code: string, create?: string): Promise<PhoneLink> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${RELAY}/room/${code}/${create ? `new?game=${create}` : "phone"}`);
    let ready = false;
    let server = false;
    let dataCb: (d: unknown) => void = () => {};
    let closeCb: () => void = () => {};
    const timer = setTimeout(() => { if (!ready) { ws.close(); reject(new Error("broker")); } }, 10000);
    const link: PhoneLink = {
      get server() { return server; },
      get open() { return ws.readyState === WebSocket.OPEN && ready; },
      send: (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); },
      close: () => ws.close(1000),
      onData: (cb) => { dataCb = cb; },
      onClose: (cb) => { closeCb = cb; },
    };
    ws.onmessage = (ev) => {
      let m: { t?: string; server?: boolean };
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (!ready) {
        if (m?.t === "hello") { ready = true; server = !!m.server; clearTimeout(timer); resolve(link); }
        return;
      }
      dataCb(m);
    };
    ws.onclose = (ev) => {
      clearTimeout(timer);
      if (!ready) {
        reject(new Error(ev.code === CLOSE_NO_HOST ? "no-room" : ev.code === CLOSE_FULL ? "full" : ev.code === CLOSE_TAKEN ? "taken" : "broker"));
        return;
      }
      ready = false;
      closeCb();
    };
  });
}
