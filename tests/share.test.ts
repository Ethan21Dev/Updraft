import { describe, expect, it } from 'vitest';
import { shareText } from '../src/share';
import type { PromptResult } from '../src/ranking';

const res = (rank: number | null, skipped = false): PromptResult => ({
  categoryId: 'x',
  prompt: 'Name a thing',
  best: rank === null ? null : { name: 'Secret answer', aliases: [], rank: rank as 1 },
  climb: rank === null ? 0 : rank * 100,
  skipped,
  refused: [],
});

describe('shareText', () => {
  it('shows altitude and one bar per prompt, without answers', () => {
    const results = [res(7), res(1), res(null), res(4), res(null, true), res(6), res(3)];
    const text = shareText(results, 2100);
    expect(text).toBe('🎈 Updraft: 2,100 ft\n▇▁·▄·▆▃');
    expect(text).not.toContain('Secret');
  });

  it('adds the play link once there is one', () => {
    expect(shareText([res(2)], 200, 'https://example.org/updraft/')).toBe('🎈 Updraft: 200 ft\n▂\nhttps://example.org/updraft/');
  });
});
