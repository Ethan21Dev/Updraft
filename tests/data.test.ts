import { describe, expect, it } from 'vitest';
import { CATALOG, availableIds } from '../src/data/catalog';
import { normalize } from '../src/matching';
import type { Category } from '../src/types';

const files = import.meta.glob<Category>('../src/data/categories/*.json', { import: 'default', eager: true });
const CLOSED_SETS: Record<string, number> = { africa_countries: 50, chemical_elements: 110, countries: 180 };

describe('category files', () => {
  it('only holds files for prompts in the catalog', () => {
    const ids = CATALOG.map((c) => c.id) as string[];
    for (const path of Object.keys(files)) {
      const id = path.split('/').pop()!.replace('.json', '');
      expect(ids, path).toContain(id);
    }
  });

  it('always has at least the dinosaur category to play', () => {
    expect(availableIds()).toContain('dinosaurs');
  });

  for (const [path, cat] of Object.entries(files)) {
    const id = path.split('/').pop()!.replace('.json', '');
    describe(id, () => {
      it('matches its catalog entry', () => {
        expect(cat.id).toBe(id);
        expect(cat.prompt).toBe(CATALOG.find((c) => c.id === id)!.prompt);
      });

      it('has enough answers', () => {
        expect(cat.answers.length).toBeGreaterThanOrEqual(CLOSED_SETS[id] ?? 200);
      });

      it('uses all 7 ranks, best known first', () => {
        const ranks = cat.answers.map((a) => a.rank);
        expect([...new Set(ranks)].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      });

      it('keeps its deep tail at rank 7, after the ranked list', () => {
        if (cat.deep === undefined) return;
        expect(cat.deep).toBeGreaterThan(0);
        expect(cat.deep).toBeLessThan(cat.answers.length);
        expect(cat.answers.slice(cat.deep).every((a) => a.rank === 7)).toBe(true);
      });

      it('has unique, non-empty names', () => {
        const keys = cat.answers.map((a) => normalize(a.name));
        expect(keys.every((k) => k.length > 0)).toBe(true);
        expect(new Set(keys).size).toBe(keys.length);
      });
    });
  }
});
