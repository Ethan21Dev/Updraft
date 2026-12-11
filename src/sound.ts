/**
 * Little chiptune blips made on the fly with Web Audio, so there are no sound
 * files. Silent where Web Audio is missing. The sound button mutes them.
 */
type Ctx = AudioContext;

let ctx: Ctx | null = null;
let muted = false;

export const isMuted = () => muted;

export function setMuted(value: boolean): void {
  muted = value;
}

/** Call from a tap: browsers only start audio after the player touches the page. */
export function unlockSound(): void {
  if (ctx) {
    void ctx.resume?.();
    return;
  }
  const AC = (globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
    .AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  try {
    ctx = new AC();
  } catch {
    ctx = null;
  }
}

/** One square-wave note: frequency in Hz, start offset and length in seconds. */
function note(freq: number, at: number, length: number, volume = 0.06, type: OscillatorType = 'square'): void {
  if (!ctx || muted) return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length + 0.02);
}

/** A pentatonic step per rank, so a more niche answer plays a higher run. */
const STEPS = [523, 587, 659, 784, 880, 1047, 1175];

export const sounds = {
  accepted(rank: number): void {
    const top = Math.max(1, Math.min(7, rank));
    for (let i = 0; i < Math.min(3, top); i++) note(STEPS[top - Math.min(3, top) + i], i * 0.06, 0.09);
  },
  notHigher(): void {
    note(440, 0, 0.08);
  },
  wrong(): void {
    note(196, 0, 0.12, 0.05, 'sawtooth');
    note(147, 0.1, 0.16, 0.05, 'sawtooth');
  },
  tick(): void {
    note(988, 0, 0.03, 0.03);
  },
  timeUp(): void {
    note(659, 0, 0.1);
    note(523, 0.1, 0.1);
    note(392, 0.2, 0.18);
  },
  roundOver(): void {
    [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.09, 0.14));
  },
};
