export interface CountdownOptions {
  /** Called on every tick with the whole seconds left (rounded up). */
  onTick?: (secondsLeft: number, msLeft: number) => void;
  /** Called once when the countdown reaches zero. */
  onExpire?: () => void;
  /** How often to tick, in ms. */
  tickMs?: number;
  /** Clock source; defaults to Date.now. */
  now?: () => number;
}

/**
 * A countdown that measures time from a clock rather than counting ticks, so a
 * slow or throttled phone never makes the round run long.
 */
export class Countdown {
  private endsAt = 0;
  private handle: ReturnType<typeof setInterval> | null = null;
  private expired = false;
  private readonly now: () => number;

  constructor(
    readonly durationMs: number,
    private readonly options: CountdownOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
  }

  start(): void {
    this.stop();
    this.expired = false;
    this.endsAt = this.now() + this.durationMs;
    this.tick();
    if (!this.expired) {
      this.handle = setInterval(() => this.tick(), this.options.tickMs ?? 100);
    }
  }

  stop(): void {
    if (this.handle !== null) {
      clearInterval(this.handle);
      this.handle = null;
    }
  }

  /** Add time to a running countdown (wrong-answer bonus). */
  addTime(ms: number): void {
    if (this.endsAt === 0 || this.expired || ms <= 0) return;
    this.endsAt += ms;
    this.tick();
  }

  get running(): boolean {
    return this.handle !== null;
  }

  msLeft(): number {
    if (this.endsAt === 0) return this.durationMs;
    return Math.max(0, this.endsAt - this.now());
  }

  secondsLeft(): number {
    return Math.ceil(this.msLeft() / 1000);
  }

  private tick(): void {
    const ms = this.msLeft();
    this.options.onTick?.(Math.ceil(ms / 1000), ms);
    if (ms <= 0 && !this.expired) {
      this.expired = true;
      this.stop();
      this.options.onExpire?.();
    }
  }
}

export const PROMPT_SECONDS = 30;

/** Blocks in the time bar; each one stands for PROMPT_SECONDS / TIME_BLOCKS seconds. */
export const TIME_BLOCKS = 15;

/**
 * How many time-bar blocks are still lit. Blocks go out one at a time, and
 * bonus time past the full bar keeps every block lit.
 */
export function blocksLeft(msLeft: number, totalMs = PROMPT_SECONDS * 1000, blocks = TIME_BLOCKS): number {
  if (msLeft <= 0) return 0;
  return Math.min(blocks, Math.ceil(msLeft / (totalMs / blocks)));
}
