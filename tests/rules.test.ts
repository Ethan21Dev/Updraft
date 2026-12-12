import { describe, expect, it } from 'vitest';
import { MAX_BONUS_MS, PROMPTS_PER_ROUND, PromptDeck, PromptScore, Round, WRONG_BONUS_MS, pickPrompts } from '../src/ranking';
import type { Category } from '../src/types';

const tiny = (id: string): Category => ({
  id,
  prompt: `Name a ${id}`,
  answers: [
    { name: 'Common', aliases: [], rank: 1 },
    { name: 'Middling', aliases: [], rank: 4 },
    { name: 'Obscure', aliases: [], rank: 7 },
  ],
});

describe('wrong-answer bonus time', () => {
  it('adds 5 s per unrecognized answer, at most 10 s a prompt', () => {
    expect(WRONG_BONUS_MS).toBe(5_000);
    expect(MAX_BONUS_MS).toBe(10_000);
    const p = new PromptScore(tiny('a'));
    expect(p.guess('nope')).toMatchObject({ kind: 'unknown', bonusMs: 5_000 });
    expect(p.guess('nada')).toMatchObject({ kind: 'unknown', bonusMs: 5_000 });
    expect(p.guess('zilch')).toMatchObject({ kind: 'unknown', bonusMs: 0 });
    expect(p.bonusMs).toBe(10_000);
  });

  it('gives no bonus for repeats or blank input', () => {
    const p = new PromptScore(tiny('a'));
    p.guess('Common');
    p.guess('Common');
    p.guess('  ');
    expect(p.bonusMs).toBe(0);
  });

  it('resets the bonus allowance on the next prompt', () => {
    const r = new Round([tiny('a'), tiny('b')]);
    r.prompt!.guess('x1x1');
    r.prompt!.guess('x2x2');
    r.finishPrompt();
    expect(r.prompt!.guess('x3x3')).toMatchObject({ bonusMs: 5_000 });
  });
});

describe('skip', () => {
  it('moves on with no climb, even after a valid answer', () => {
    const r = new Round([tiny('a'), tiny('b')]);
    r.prompt!.guess('Obscure');
    const res = r.skip();
    expect(res).toMatchObject({ skipped: true, climb: 0, best: null, categoryId: 'a' });
    expect(r.promptNumber).toBe(2);
    expect(r.altitude).toBe(0);
  });
});

describe('hint', () => {
  const hints = { a: { clue: 'A clue', answer: 'Obscure' } };

  it('can be used once per round, then is gone', () => {
    const r = new Round([tiny('a'), tiny('a')], hints);
    expect(r.canHint).toBe(true);
    expect(r.useHint()).toEqual(hints.a);
    expect(r.canHint).toBe(false);
    expect(r.useHint()).toBeNull();
    r.finishPrompt();
    expect(r.canHint).toBe(false);
    expect(r.hintUsed).toBe(true);
  });

  it('stays available until a prompt with a clue comes up', () => {
    const r = new Round([tiny('b'), tiny('a')], hints);
    expect(r.canHint).toBe(false);
    r.finishPrompt();
    expect(r.canHint).toBe(true);
  });

  it('puts no cap on the rank of the hinted answer', () => {
    const r = new Round([tiny('a')], hints);
    r.useHint();
    expect(r.prompt!.guess('Obscure')).toMatchObject({ kind: 'accepted', rank: 7 });
    expect(r.altitude).toBe(700);
  });
});

describe('pickPrompts', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `c${i}`);

  it('serves 7 different prompts from 12', () => {
    expect(PROMPTS_PER_ROUND).toBe(7);
    const picked = pickPrompts(ids);
    expect(picked).toHaveLength(7);
    expect(new Set(picked).size).toBe(7);
    picked.forEach((id) => expect(ids).toContain(id));
  });

  it('uses all of them when fewer than 7 exist', () => {
    expect(pickPrompts(['a', 'b']).sort()).toEqual(['a', 'b']);
  });

  it('is random but repeatable with a fixed source', () => {
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const a = pickPrompts(ids, 7, rng);
    seed = 1;
    expect(pickPrompts(ids, 7, rng)).toEqual(a);
  });
});

describe('PromptDeck', () => {
  const ids = Array.from({ length: 60 }, (_, i) => `c${i}`);

  it('never repeats a prompt until every one has come up', () => {
    const deck = new PromptDeck(ids);
    const seen: string[] = [];
    for (let round = 0; round < 8; round++) seen.push(...deck.deal());
    // 8 rounds of 7 is 56 prompts: all different.
    expect(new Set(seen).size).toBe(56);
  });

  it('keeps each round free of repeats when the deck runs out mid-round', () => {
    const deck = new PromptDeck(ids);
    for (let round = 0; round < 40; round++) {
      const hand = deck.deal();
      expect(hand).toHaveLength(7);
      expect(new Set(hand).size).toBe(7);
    }
  });

  it('deals everything when there are fewer than 7 prompts', () => {
    expect(new PromptDeck(['a', 'b']).deal().sort()).toEqual(['a', 'b']);
  });
});
