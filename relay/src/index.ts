// Gameshow's relay: a Cloudflare Worker with one Durable Object per room code.
//
// Online rooms run right here: the object holds the game (shared/online.ts),
// saves it after every move, and sends each player their own view.
//
//   wss://<relay>/room/ABCD/new?game=glint      open an online room, as its first player
//
// "One TV" rooms run on the laptop showing the TV screen, and the object only
// passes messages. The host laptop and every phone each hold one WebSocket to the room's
// object. The game itself (rules,
// questions, who the imposter is) stays on the laptop. Each phone's messages
// go only to the laptop, and the laptop's replies to a phone go only to that
// phone.
//
//   wss://<relay>/room/ABCD/host?key=<secret>   the laptop (key proves it's the same laptop after a reload)
//   wss://<relay>/room/ABCD/phone               a phone
//
// Laptop <-> relay frames:  {k:"open",link} {k:"msg",link,data} {k:"close",link}   (relay -> laptop)
//                           {k:"send",link,data} {k:"close",link}                  (laptop -> relay)
// Phone <-> relay frames:   the game's own messages, unchanged.

import { DurableObject } from "cloudflare:workers";
import { ONLINE_GAMES, OnlineRoom, type OnlineGameId, type SavedOnline } from "../../shared/online";

export interface Env {
  ROOMS: DurableObjectNamespace<RoomRelay>;
  ALLOWED_ORIGINS?: string;
}

const MAX_PHONES = 30;          // a room holds 20 players; leave room for reconnects
const MAX_FRAME = 16 * 1024;         // what a phone sends is tiny
const MAX_HOST_FRAME = 512 * 1024;  // a big room's end-of-game history is not
const IDLE_MS = 2 * 60 * 60 * 1000; // forget a room 2 hours after its last activity

// Close codes phones and the laptop understand.
export const CLOSE = { NO_HOST: 4004, HOST_LEFT: 4001, TAKEN: 4009, REPLACED: 4010, FULL: 4029 } as const;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/" || url.pathname === "/healthz") return new Response("Off Script relay OK\n");

    const m = url.pathname.match(/^\/room\/([A-Z]{4})\/(host|phone|new)$/);
    if (!m) return new Response("Not found", { status: 404 });
    if (req.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });

    const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const origin = req.headers.get("Origin") ?? "";
    if (allowed.length && !allowed.includes(origin)) return new Response("Origin not allowed", { status: 403 });

    const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
    return stub.fetch(req);
  },
};

interface Attachment { role: "host" | "phone"; link?: string; seat?: string | null }

export class RoomRelay extends DurableObject<Env> {
  private online: OnlineRoom | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // The laptop pings to find out if its connection has quietly died. Answered without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    // Cloudflare may restart this object at any time: pick the game up where it was.
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<SavedOnline>("online");
      if (!saved) return;
      this.online = this.run(saved.room.code, saved.game, saved);
      for (const ws of ctx.getWebSockets("phone")) {
        const at = ws.deserializeAttachment() as Attachment | null;
        if (at?.link && ws.readyState === WebSocket.OPEN) this.online.open(this.link(ws, at.link), at.seat ?? null);
      }
      this.online.resync();
    });
  }

  // ---------------------------------------------------------------- online rooms
  private run(code: string, game: OnlineGameId, saved?: SavedOnline) {
    return new OnlineRoom(code, game, (s) => void this.ctx.storage.put("online", s), saved);
  }

  private link(ws: WebSocket, id: string) {
    return {
      id,
      send: (m: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); },
      close: () => { try { ws.close(1000, "Closed by host"); } catch { /* already closed */ } },
    };
  }

  /** Note on each socket whose it is, so a restart can seat everyone again. */
  private noteSeats() {
    for (const ws of this.ctx.getWebSockets("phone")) {
      const at = ws.deserializeAttachment() as Attachment | null;
      if (!at?.link) continue;
      const seat = this.online!.seatOf(at.link);
      if ((at.seat ?? null) !== seat) ws.serializeAttachment({ ...at, seat } satisfies Attachment);
    }
  }

  private async endOnline() {
    this.online = null;
    await this.ctx.storage.deleteAll();
  }

  // ---------------------------------------------------------------- connections

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const [, , code, what] = url.pathname.split("/");
    const role = what === "host" ? "host" : "phone";
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];

    if (what === "new") {
      const game = url.searchParams.get("game") as OnlineGameId;
      if (!ONLINE_GAMES.includes(game)) return new Response("No such game", { status: 400 });
      if (this.online || this.host() || (await this.ctx.storage.get("hostKey"))) {
        this.ctx.acceptWebSocket(server, ["rejected"]);
        server.close(CLOSE.TAKEN, "Room code taken");
        return new Response(null, { status: 101, webSocket: client });
      }
      this.online = this.run(code, game);
    }

    if (role === "host") {
      const key = url.searchParams.get("key") ?? "";
      const known = await this.ctx.storage.get<string>("hostKey");
      if (!key || key.length < 16 || (known && known !== key) || this.online) {
        // Another laptop owns this code: the new laptop picks a different one.
        this.ctx.acceptWebSocket(server, ["rejected"]);
        server.close(CLOSE.TAKEN, "Room code taken");
        return new Response(null, { status: 101, webSocket: client });
      }
      if (!known) await this.ctx.storage.put("hostKey", key);
      // One laptop connection at a time: a reload replaces the old one.
      for (const old of this.ctx.getWebSockets("host")) old.close(CLOSE.REPLACED, "Opened again");
      this.ctx.acceptWebSocket(server, ["host"]);
      server.serializeAttachment({ role: "host" } satisfies Attachment);
      // Phones still attached to a previous laptop connection reconnect and resume.
      for (const ws of this.ctx.getWebSockets("phone")) ws.close(CLOSE.HOST_LEFT, "Host reconnected");
    } else {
      const host = this.host();
      if (!host && !this.online) {
        this.ctx.acceptWebSocket(server, ["rejected"]);
        server.close(CLOSE.NO_HOST, "No room with that code");
        return new Response(null, { status: 101, webSocket: client });
      }
      if (this.ctx.getWebSockets("phone").filter((ws) => ws.readyState === WebSocket.OPEN).length >= MAX_PHONES) {
        this.ctx.acceptWebSocket(server, ["rejected"]);
        server.close(CLOSE.FULL, "Room is full");
        return new Response(null, { status: 101, webSocket: client });
      }
      const link = crypto.randomUUID();
      this.ctx.acceptWebSocket(server, ["phone", link]);
      server.serializeAttachment({ role: "phone", link } satisfies Attachment);
      if (this.online) this.online.open(this.link(server, link));
      else host!.send(JSON.stringify({ k: "open", link }));
      server.send(JSON.stringify({ t: "hello", ...(this.online ? { server: true } : {}) })); // tells the phone it reached a live room
    }
    await this.touch();
    return new Response(null, { status: 101, webSocket: client });
  }

  private host(): WebSocket | null {
    // A dropped laptop's old socket lingers after we close it: never pick that one.
    return this.ctx.getWebSockets("host").find((ws) => ws.readyState === WebSocket.OPEN) ?? null;
  }

  private phone(link: string): WebSocket | null {
    return this.ctx.getWebSockets(link)[0] ?? null;
  }

  private async touch() {
    await this.ctx.storage.setAlarm(Date.now() + IDLE_MS);
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_HOST_FRAME) return;
    const at = ws.deserializeAttachment() as Attachment | null;
    if (!at) return;
    if (at.role === "phone" && raw.length > MAX_FRAME) return;
    if (at.role === "host" && ws !== this.host()) return;
    if (at.role === "phone" && this.online) {
      let m: unknown;
      try { m = JSON.parse(raw); } catch { return; }
      this.online.message(at.link!, m);
      if (this.online.closed) return this.endOnline();
      return this.noteSeats();
    }
    if (at.role === "phone") {
      this.host()?.send(JSON.stringify({ k: "msg", link: at.link, data: raw }));
      return;
    }
    // From the laptop: deliver to one phone.
    let f: { k?: string; link?: string; data?: string };
    try { f = JSON.parse(raw); } catch { return; }
    if (typeof f.link !== "string") return;
    const target = this.phone(f.link);
    if (!target) return;
    if (f.k === "send" && typeof f.data === "string") target.send(f.data);
    else if (f.k === "close") target.close(1000, "Closed by host");
  }

  async webSocketClose(ws: WebSocket, code: number) {
    const at = ws.deserializeAttachment() as Attachment | null;
    if (at?.role === "phone" && this.online) {
      this.online.closedLink(at.link!);
      this.noteSeats();
    } else if (at?.role === "phone") {
      this.host()?.send(JSON.stringify({ k: "close", link: at.link }));
    } else if (at?.role === "host" && code !== CLOSE.REPLACED && !this.host()) {
      // Laptop gone (closed, reloading, asleep): phones retry until it's back.
      for (const p of this.ctx.getWebSockets("phone")) p.close(CLOSE.HOST_LEFT, "Host left");
    }
    try { ws.close(code === 1005 ? 1000 : code, "bye"); } catch { /* already closed */ }
    await this.touch();
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws, 1011);
  }

  /** Nobody has used the room for 2 hours: forget it so the code can be reused. */
  async alarm() {
    if (this.ctx.getWebSockets("host").length || this.ctx.getWebSockets("phone").length) return this.touch();
    await this.endOnline();
  }
}
