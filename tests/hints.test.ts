import { describe, expect, it } from 'vitest';
import { CATALOG, availableIds, loadCategory } from '../src/data/catalog';
import { HINTS } from '../src/data/hints';
import { AnswerMatcher, normalize } from '../src/matching';

describe('hints', () => {
  it('only has hints for prompts in the catalog', () => {
    const ids = CATALOG.map((c) => c.id) as string[];
    for (const id of Object.keys(HINTS)) expect(ids).toContain(id);
  });

  for (const id of availableIds()) {
    describe(id, () => {
      it('has a clue', () => {
        expect(HINTS[id], `no hint for ${id}`).toBeDefined();
        expect(HINTS[id].clue.length).toBeGreaterThan(20);
      });

      it('points at one of its most niche answers (rank 6 or 7)', async () => {
        const category = await loadCategory(id);
        const found = new AnswerMatcher(category.answers).match(HINTS[id].answer);
        expect(found, `${HINTS[id].answer} is not on the ${id} list`).not.toBeNull();
        expect(found!.exact).toBe(true);
        expect(found!.answer.rank).toBeGreaterThanOrEqual(6);
      });

      it("doesn't give the answer away", () => {
        expect(normalize(HINTS[id].clue)).not.toContain(normalize(HINTS[id].answer));
      });
    });
  }
});
