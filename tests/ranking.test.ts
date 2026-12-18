import { describe, expect, it } from 'vitest';
import { FEET_PER_RANK, MAX_REFUSED, PromptScore, Round, climbForRank } from '../src/ranking';
import { dinosaurs } from '../src/data/dinosaurs';
import type { Category } from '../src/types';

describe('climbForRank', () => {
  it('climbs 100 ft per rank and nothing without an answer', () => {
    expect(FEET_PER_RANK).toBe(100);
    expect(climbForRank(null)).toBe(0);
    expect(climbForRank(1)).toBe(100);
    expect(climbForRank(7)).toBe(700);
  });
});

describe('dinosaur category', () => {
  it('has answers in every rank from 1 to 7', () => {
    const ranks = new Set(dinosaurs.answers.map((a) => a.rank));
    expect([...ranks].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('has no duplicate names', () => {
    const names = dinosaurs.answers.map((a) => a.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('PromptScore', () => {
  it('ranks an accepted answer by how niche it is', () => {
    const p = new PromptScore(dinosaurs);
    expect(p.guess('Triceratops')).toMatchObject({ kind: 'accepted', rank: 1, newBest: true });
    expect(p.guess('Nigersaurus')).toMatchObject({ kind: 'accepted', rank: 6, newBest: true });
  });

  it('keeps the best rank when a more common answer comes later', () => {
    const p = new PromptScore(dinosaurs);
    p.guess('Eoraptor');
    expect(p.guess('Stegosaurus')).toMatchObject({ kind: 'accepted', rank: 1, newBest: false });
    expect(p.bestRank).toBe(7);
    expect(p.best?.name).toBe('Eoraptor');
    expect(p.climb).toBe(700);
  });

  it('allows unlimited answers and lists every accepted one', () => {
    const p = new PromptScore(dinosaurs);
    ['T rex', 'Diplodocus', 'Iguanodon', 'Baryonyx', 'Troodon'].forEach((g) => p.guess(g));
    expect(p.accepted.map((a) => a.name)).toEqual([
      'Tyrannosaurus', 'Diplodocus', 'Iguanodon', 'Baryonyx', 'Troodon',
    ]);
    expect(p.bestRank).toBe(6);
  });

  it('rejects unknown and empty answers without changing the score', () => {
    const p = new PromptScore(dinosaurs);
    expect(p.guess('Pterodactyl')).toEqual({ kind: 'unknown', input: 'Pterodactyl', bonusMs: 5000 });
    expect(p.guess('   ')).toEqual({ kind: 'empty' });
    expect(p.bestRank).toBeNull();
    expect(p.climb).toBe(0);
  });

  it('flags a repeat of the same answer, even via an alias or typo', () => {
    const p = new PromptScore(dinosaurs);
    p.guess('Tyrannosaurus');
    expect(p.guess('T-rex')).toMatchObject({ kind: 'duplicate' });
    p.guess('Iguanodon');
    expect(p.guess('Iguanadon')).toMatchObject({ kind: 'duplicate' });
    expect(p.accepted).toHaveLength(2);
  });
});

const tiny = (id: string): Category => ({
  id,
  prompt: `Name a ${id}`,
  answers: [
    { name: 'Common', aliases: [], rank: 1 },
    { name: 'Middling', aliases: [], rank: 4 },
    { name: 'Obscure', aliases: [], rank: 7 },
  ],
});

describe('refused answers', () => {
  it('keeps each refused answer once, tidied, for "Suggest it"', () => {
    const p = new PromptScore(dinosaurs);
    p.guess('  Dreadnoughtus  maximus ');
    p.guess('dreadnoughtus maximus');
    p.guess('Stegosaurus');
    p.guess('x'.repeat(81));
    expect(p.refused).toEqual(['Dreadnoughtus maximus']);
    for (let i = 0; i < 20; i++) p.guess(`Notasaurus ${i}`);
    expect(p.refused).toHaveLength(MAX_REFUSED);
  });

  it('passes them on in the prompt result', () => {
    const r = new Round([dinosaurs]);
    r.prompt!.guess('Fakeosaurus');
    expect(r.skip().refused).toEqual(['Fakeosaurus']);
  });
});

describe('Round', () => {
  it('adds up the best climb from each prompt', () => {
    const r = new Round([tiny('a'), tiny('b'), tiny('c')]);
    r.prompt!.guess('Middling');
    r.prompt!.guess('Common');
    expect(r.altitude).toBe(400);
    r.finishPrompt();
    expect(r.promptNumber).toBe(2);
    r.prompt!.guess('Obscure');
    r.finishPrompt();
    r.finishPrompt(); // time ran out with no valid answer: no climb
    expect(r.isOver).toBe(true);
    expect(r.altitude).toBe(1100);
    expect(r.results.map((x) => x.climb)).toEqual([400, 700, 0]);
    expect(r.results[2].best).toBeNull();
    expect(r.results[2].skipped).toBe(false);
    expect(r.results.map((x) => x.categoryId)).toEqual(['a', 'b', 'c']);
  });

  it('counts the current prompt in the live altitude but not in the banked one', () => {
    const r = new Round([tiny('a'), tiny('b')]);
    r.prompt!.guess('Common');
    r.finishPrompt();
    r.prompt!.guess('Obscure');
    expect(r.bankedAltitude).toBe(100);
    expect(r.altitude).toBe(800);
  });

  it('refuses to finish a prompt after the round is over', () => {
    const r = new Round([tiny('a')]);
    r.finishPrompt();
    expect(() => r.finishPrompt()).toThrow();
  });

  it('needs at least one prompt', () => {
    expect(() => new Round([])).toThrow();
  });
});
