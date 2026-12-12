// Small synthesized sounds, no audio files needed.
let ctx: AudioContext | null = null;
const ac = () => (ctx ??= new (window.AudioContext || (window as any).webkitAudioContext)());

export function unlockAudio() { try { ac().resume(); } catch { /* no audio */ } }

function tone(freq: number, start: number, dur: number, type: OscillatorType = "sine", vol = 0.15, slideTo?: number) {
  const c = ac();
  const t = c.currentTime + start;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sounds = {
  deal: () => { tone(660, 0, 0.18, "triangle"); tone(990, 0.09, 0.25, "triangle"); },
  lock: () => tone(520, 0, 0.12, "square", 0.06, 780),
  reveal: () => { tone(300, 0, 0.45, "sawtooth", 0.06, 900); tone(1200, 0.35, 0.35, "triangle", 0.12); },
  crew: () => [523, 659, 784].forEach((f, i) => tone(f, i * 0.1, 0.3, "triangle", 0.12)),
  imposter: () => { tone(220, 0, 0.5, "sawtooth", 0.1, 110); tone(233, 0.05, 0.5, "square", 0.05, 116); },
};

export function play(name: keyof typeof sounds, enabled: boolean) {
  if (!enabled) return;
  try { sounds[name](); } catch { /* audio blocked */ }
}
