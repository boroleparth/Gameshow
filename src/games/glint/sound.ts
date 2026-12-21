// Glint's sound effects: glass, paper and brass, made in the browser (no files).
// Approved on the sound design page. Every sound plays at "level": 1 for your
// own moves and prompts, 0.5 for other players' moves.
import type { Gem } from "../../../shared/glint/cards";

const MUTE_KEY = "glint.muted";
const VOLUME = 0.6;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = (() => { try { return localStorage.getItem(MUTE_KEY) === "1"; } catch { return false; } })();

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      master = ctx.createGain();
      master.gain.value = VOLUME;
      master.connect(ctx.destination);
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}

// Browsers only start audio after a tap: wake it on the first one.
if (typeof window !== "undefined") {
  const wake = () => { audio(); removeEventListener("pointerdown", wake); removeEventListener("keydown", wake); };
  addEventListener("pointerdown", wake);
  addEventListener("keydown", wake);
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? "1" : "0"); } catch { /* storage blocked */ }
  if (!m) audio();
}

// ---------------------------------------------------------------- building blocks
type ToneOpts = { type?: OscillatorType; gain?: number; attack?: number; bend?: number; partials?: [number, number][] };
function tone(out: AudioNode, f: number, t: number, dur: number, { type = "sine", gain = 0.3, attack = 0.004, bend = 0, partials = [] }: ToneOpts = {}) {
  const c = ctx!;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (bend) o.frequency.exponentialRampToValueAtTime(f * bend, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.05);
  for (const [m, a] of partials) tone(out, f * m, t, dur * 0.6, { gain: gain * a, attack });
}

let noiseBuf: AudioBuffer | null = null;
type NoiseOpts = { from?: number; to?: number; q?: number; gain?: number; type?: BiquadFilterType };
function noise(out: AudioNode, t: number, dur: number, { from = 800, to = 3000, q = 1, gain = 0.2, type = "bandpass" }: NoiseOpts = {}) {
  const c = ctx!;
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = noiseBuf;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.25);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random());
  s.stop(t + dur);
}

/** Each gem has its own note, on a pentatonic scale. */
export const GEM_NOTE: Record<Gem, number> = { ruby: 523.25, jade: 587.33, sapphire: 659.25, amber: 783.99, amethyst: 880, moon: 1046.5 };
const tink = (o: AudioNode, f: number, t: number, gain = 0.22) => { tone(o, f, t, 0.45, { gain, partials: [[2.76, 0.35], [5.4, 0.12]] }); noise(o, t, 0.03, { from: 6000, to: 9000, gain: 0.05 }); };
const bell = (o: AudioNode, f: number, t: number, gain = 0.2, dur = 1.2) => tone(o, f, t, dur, { gain, partials: [[2, 0.4], [3.01, 0.2], [4.2, 0.08]] });

// ---------------------------------------------------------------- the sounds
const SOUNDS = {
  take: (o: AudioNode, t: number, gems: Gem[] = ["ruby", "sapphire", "amethyst"]) => {
    const same = gems.length === 2 && gems[0] === gems[1];
    gems.forEach((g, i) => tink(o, GEM_NOTE[g] * (same && i ? 2 : 1), t + i * (same ? 0.12 : 0.09), same && i ? 0.18 : 0.22));
  },
  hold: (o: AudioNode, t: number) => { noise(o, t, 0.28, { from: 400, to: 2400, q: 0.7, gain: 0.18 }); bell(o, GEM_NOTE.moon * 1.5, t + 0.22, 0.08, 0.9); bell(o, GEM_NOTE.moon * 2, t + 0.3, 0.05, 0.8); },
  /** The whoosh while the card flies, and the thunk as it lands (about 0.6s later). */
  buy: (o: AudioNode, t: number) => { noise(o, t, 0.45, { from: 300, to: 4000, q: 0.6, gain: 0.2 }); tone(o, 140, t + 0.55, 0.25, { type: "triangle", gain: 0.45, bend: 0.6 }); noise(o, t + 0.55, 0.08, { from: 1200, to: 600, q: 2, gain: 0.15 }); },
  /** One clink per gem paid, falling, as they fly into the bank. */
  pay: (o: AudioNode, t: number, gems: Gem[] = []) => { gems.slice(0, 8).forEach((g, i) => tink(o, GEM_NOTE[g], t + i * 0.07, 0.15)); },
  flip: (o: AudioNode, t: number) => { noise(o, t, 0.12, { from: 2500, to: 900, q: 1.2, gain: 0.22 }); noise(o, t + 0.06, 0.06, { from: 5000, to: 3000, q: 2, gain: 0.08 }); },
  turn: (o: AudioNode, t: number) => { bell(o, 783.99, t, 0.18); bell(o, 1046.5, t + 0.16, 0.18); },
  patron: (o: AudioNode, t: number) => { [392, 523.25, 659.25].forEach((f, i) => tone(o, f, t + i * 0.13, 0.5 + (i === 2 ? 0.4 : 0), { type: "sawtooth", gain: 0.06, attack: 0.03, partials: [[1.005, 0.8]] })); bell(o, 1318.5, t + 0.3, 0.06); },
  giveback: (o: AudioNode, t: number, gem: Gem = "ruby") => { tone(o, GEM_NOTE[gem] / 1.6, t, 0.3, { gain: 0.18, partials: [[2.76, 0.2]] }); },
  deny: (o: AudioNode, t: number) => { tone(o, 110, t, 0.18, { type: "triangle", gain: 0.3, bend: 0.8 }); noise(o, t, 0.08, { from: 400, to: 200, gain: 0.08, type: "lowpass" }); },
  last: (o: AudioNode, t: number) => { tone(o, 98, t, 2.4, { gain: 0.3, attack: 0.02, partials: [[2.02, 0.5], [2.98, 0.25], [4.1, 0.15], [5.4, 0.08]] }); },
  win: (o: AudioNode, t: number) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(o, f, t + i * 0.12, 0.13, 1.6)); [523.25, 659.25, 783.99].forEach((f) => tone(o, f, t + 0.55, 1.4, { type: "triangle", gain: 0.05, attack: 0.05 })); },
};
export type SoundName = keyof typeof SOUNDS;

/** Play a sound after `delay` seconds, at `level` (1 = yours, 0.5 = someone else's). */
export function sfx<K extends SoundName>(name: K, opts: { delay?: number; level?: number; arg?: Parameters<(typeof SOUNDS)[K]>[2] } = {}) {
  if (muted) return;
  const c = audio();
  if (!c || !master || c.state !== "running") return;
  try {
    const g = c.createGain();
    g.gain.value = opts.level ?? 1;
    g.connect(master);
    const fn = SOUNDS[name] as (o: AudioNode, t: number, a?: unknown) => void;
    fn(g, c.currentTime + 0.01 + (opts.delay ?? 0), opts.arg);
    setTimeout(() => g.disconnect(), ((opts.delay ?? 0) + 3) * 1000);
  } catch { /* audio blocked */ }
}
