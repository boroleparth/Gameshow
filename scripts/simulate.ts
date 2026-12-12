// End-to-end check with simulated phones: npm run simulate [-- 20]
// Starts the real server, connects a host and N-1 players, plays rounds, and
// checks secrecy (each phone only ever receives its own question), timing,
// the 21st-player refusal and reconnecting to the same seat.
import { spawn } from "node:child_process";
import { io, type Socket } from "socket.io-client";
import type { ClientState } from "../shared/types.js";

const N = Number(process.argv[2]) || 20;
const PORT = 3999;
const URL = `http://localhost:${PORT}`;

const server = spawn("npx", ["tsx", "server/index.ts"], { env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise<void>((res) => server.stdout!.on("data", (d) => { if (String(d).includes("server on")) res(); }));

let failures = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) failures++; };

interface Phone { s: Socket; name: string; id?: string; token?: string; state?: ClientState; raw: string[]; times: Map<string, number> }
const connect = (name: string): Promise<Phone> => new Promise((res) => {
  const s = io(URL, { transports: ["websocket"], forceNew: true });
  const ph: Phone = { s, name, raw: [], times: new Map() };
  s.onAny((ev, payload) => {
    ph.raw.push(JSON.stringify(payload));
    if (ev === "state") {
      ph.state = payload;
      const k = payload.me?.kind + ":" + (payload.me?.roundId ?? "");
      if (!ph.times.has(k)) ph.times.set(k, performance.now());
    }
  });
  s.on("connect", () => res(ph));
});
const emit = <T>(s: Socket, ev: string, ...args: unknown[]) => new Promise<T>((res) => s.emit(ev, ...args, res));
const settle = () => new Promise((r) => setTimeout(r, 250));

try {
  const host = await connect("Host");
  const created = await emit<any>(host.s, "room:create", { hostName: "Host" });
  check(created.ok && /^[A-Z]{4}$/.test(created.code), `room created (${created.code})`);
  const code = created.code;

  const players: Phone[] = [];
  for (let i = 1; i < N; i++) {
    const ph = await connect(`P${i}`);
    const r = await emit<any>(ph.s, "player:join", { code, name: ph.name });
    ph.id = r.playerId; ph.token = r.token;
    players.push(ph);
  }
  await settle();
  check(host.state!.host!.readyCount === N, `${N} players in the room`);

  if (N >= 20) {
    const extra = await connect("Extra");
    const r = await emit<any>(extra.s, "player:join", { code, name: "Extra" });
    check(!r.ok && /Room is full \(20 players\)/.test(r.error), `21st player refused: "${r.error}"`);
    extra.s.close();
  }
  const dup = await connect("Dup");
  const d = await emit<any>(dup.s, "player:join", { code, name: "p1" });
  check(!d.ok, "duplicate name refused");
  dup.s.close();

  const all = [host, ...players];
  for (let round = 1; round <= 3; round++) {
    all.forEach((p) => (p.raw = []));
    const t0 = performance.now();
    await emit(host.s, "host:action", { type: "start" });
    await settle();
    const qs = all.map((p) => (p.state!.me?.kind === "question" ? p.state!.me.question : null));
    const uniq = [...new Set(qs)];
    check(qs.every(Boolean) && uniq.length === 2, `round ${round}: every phone got a question, 2 distinct texts`);
    const counts = uniq.map((q) => qs.filter((x) => x === q).length).sort((a, b) => a - b);
    check(counts[0] === 1, `round ${round}: exactly 1 imposter (${counts.join(" vs ")})`);
    const [decoy, main] = counts[0] === qs.filter((x) => x === uniq[0]).length ? [uniq[0], uniq[1]] : [uniq[1], uniq[0]];

    // Secrecy: no phone received the other question or any role field before Reveal.
    const leaks = all.filter((p) => {
      const mine = p.state!.me!.kind === "question" ? (p.state!.me as any).question : "";
      const other = mine === main ? decoy! : main!;
      // Past rounds in the host summary are fair game; everything else must not leak.
      const live = p.raw.map((m) => { const o = JSON.parse(m); if (o?.host) delete o.host.history; return JSON.stringify(o); });
      return live.some((m) => m.includes(other) || /youWereImposter|imposterNames/.test(m));
    });
    check(leaks.length === 0, `round ${round}: no phone received the other question or a role before Reveal`);

    const roundId = (host.state!.me as any).roundId;
    const arrivals = all.map((p) => p.times.get(`question:${roundId}`)! - t0);
    const spread = Math.max(...arrivals) - Math.min(...arrivals);
    check(spread < 1000, `round ${round}: questions arrived within ${spread.toFixed(0)} ms of each other`);

    // Reconnect one phone mid-round: same seat and same screen.
    const p = players[0];
    p.s.close();
    await settle();
    const back = await connect(p.name);
    const rr = await emit<any>(back.s, "player:resume", { code, playerId: p.id, token: p.token });
    await settle();
    check(rr.ok && (back.state!.me as any)?.question === (p.state!.me as any).question, `round ${round}: reconnected phone returns to the same question`);
    back.raw = p.raw; back.id = p.id; back.token = p.token;
    players[0] = back; all[1] = back;

    for (const ph of all) await emit(ph.s, "player:lock", { roundId });
    await settle();
    const hv = host.state!.host!;
    check(hv.players.filter((x) => x.inRound).every((x) => x.locked), `round ${round}: host sees everyone locked in`);
    check(!JSON.stringify(hv).includes(decoy!), `round ${round}: host view has no decoy before Show imposter`);

    await emit(host.s, "host:action", { type: "reveal" });
    await settle();
    check(all.every((x) => x.state!.me?.kind === "reveal" && (x.state!.me as any).main === main), `round ${round}: every phone shows the main question at Reveal`);
    const crewWithDecoy = all.filter((x) => (x.state!.me as any).kind === "reveal" && x.raw.some((m) => m.includes(decoy!)));
    check(crewWithDecoy.length === 1, `round ${round}: decoy reached only the imposter's phone before Show imposter`);

    await emit(host.s, "host:action", { type: "showImposter" });
    await settle();
    const imps = all.filter((x) => (x.state!.me as any).youWereImposter);
    check(imps.length === 1 && all.every((x) => (x.state!.me as any).imposterNames?.[0] === imps[0].name), `round ${round}: Show imposter names ${imps[0]?.name} on every phone`);
  }

  await emit(host.s, "host:action", { type: "end" });
  await settle();
  check(host.state!.host!.phase === "gameover" && host.state!.host!.history.length === 3, "game over with a 3-round summary");
  const r = await emit<any>(host.s, "host:action", { type: "next" });
  check(!r.ok, "invalid action refused");
  const pr = await emit<any>(players[1].s, "host:action", { type: "newGame" });
  check(!pr.ok && /Only the host/.test(pr.error), "players can't use host actions");
  all.forEach((p) => p.s.close());
} catch (e) {
  console.error(e);
  failures++;
} finally {
  server.kill();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
