import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Countdown, PROMPT_SECONDS, blocksLeft, TIME_BLOCKS } from '../src/timer';

describe('Countdown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses a 30 second prompt timer', () => {
    expect(PROMPT_SECONDS).toBe(30);
  });

  it('counts down from 30 s and expires once at zero', () => {
    const onExpire = vi.fn();
    const seconds: number[] = [];
    const c = new Countdown(30_000, { onExpire, onTick: (s) => seconds.push(s), tickMs: 1000 });
    c.start();
    expect(c.secondsLeft()).toBe(30);
    expect(seconds[0]).toBe(30);

    vi.advanceTimersByTime(29_000);
    expect(c.secondsLeft()).toBe(1);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1_000);
    expect(c.secondsLeft()).toBe(0);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(c.running).toBe(false);

    vi.advanceTimersByTime(10_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('rounds partial seconds up so the display never shows 0 early', () => {
    const c = new Countdown(30_000, { tickMs: 100 });
    c.start();
    vi.advanceTimersByTime(29_100);
    expect(c.secondsLeft()).toBe(1);
    expect(c.msLeft()).toBe(900);
    c.stop();
  });

  it('follows the clock, not the number of ticks', () => {
    let now = 0;
    const onExpire = vi.fn();
    const c = new Countdown(30_000, { now: () => now, onExpire, tickMs: 100 });
    c.start();
    // The phone is throttled: only one tick fires, but 31 s have passed.
    now = 31_000;
    vi.advanceTimersByTime(100);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('stops without expiring and can restart from full time', () => {
    const onExpire = vi.fn();
    const c = new Countdown(5_000, { onExpire });
    c.start();
    vi.advanceTimersByTime(3_000);
    c.stop();
    vi.advanceTimersByTime(10_000);
    expect(onExpire).not.toHaveBeenCalled();
    c.start();
    expect(c.secondsLeft()).toBe(5);
    vi.advanceTimersByTime(5_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('adds bonus time to a running countdown', () => {
    const onExpire = vi.fn();
    const c = new Countdown(30_000, { onExpire });
    c.start();
    vi.advanceTimersByTime(20_000);
    c.addTime(5_000);
    expect(c.secondsLeft()).toBe(15);
    vi.advanceTimersByTime(14_000);
    expect(onExpire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
    c.addTime(5_000);
    expect(c.secondsLeft()).toBe(0);
  });

  it('reports full time before it starts', () => {
    expect(new Countdown(30_000).secondsLeft()).toBe(30);
  });
});

describe('blocksLeft', () => {
  it('turns blocks off one at a time, one per 2 seconds', () => {
    expect(TIME_BLOCKS).toBe(15);
    expect(blocksLeft(30_000)).toBe(15);
    expect(blocksLeft(28_001)).toBe(15);
    expect(blocksLeft(28_000)).toBe(14);
    expect(blocksLeft(3_000)).toBe(2);
    expect(blocksLeft(1)).toBe(1);
    expect(blocksLeft(0)).toBe(0);
    expect(blocksLeft(-50)).toBe(0);
  });

  it('keeps the bar full while bonus time runs past 30 s', () => {
    expect(blocksLeft(40_000)).toBe(15);
  });
});
