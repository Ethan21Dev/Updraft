import type { Rank } from './types';
import { AnswerMatcher } from './matching';
import type { Answer, Category } from './types';

/** The balloon climbs this far for each rank of a prompt's best answer. */
export const FEET_PER_RANK = 100;
export const MAX_RANK = 7;

/** Feet climbed for a prompt whose best answer has this rank (null = none). */
export function climbForRank(rank: Rank | null): number {
  return rank === null ? 0 : rank * FEET_PER_RANK;
}

export type GuessResult =
  | { kind: 'empty' }
  | { kind: 'unknown'; input: string }
  | { kind: 'duplicate'; answer: Answer }
  | { kind: 'accepted'; answer: Answer; rank: Rank; newBest: boolean };

/**
 * Tracks the guesses for one prompt. Players can answer as many times as they
 * like; the best (most niche) rank is what counts.
 */
export class PromptScore {
  private readonly matcher: AnswerMatcher;
  private readonly used = new Set<string>();
  private bestAnswer: Answer | null = null;
  readonly accepted: Answer[] = [];

  constructor(readonly category: Category) {
    this.matcher = AnswerMatcher.forCategory(category);
  }

  guess(input: string): GuessResult {
    if (!input.trim()) return { kind: 'empty' };
    const m = this.matcher.match(input);
    if (!m) return { kind: 'unknown', input };
    if (this.used.has(m.answer.name)) return { kind: 'duplicate', answer: m.answer };

    this.used.add(m.answer.name);
    this.accepted.push(m.answer);
    const newBest = !this.bestAnswer || m.answer.rank > this.bestAnswer.rank;
    if (newBest) this.bestAnswer = m.answer;
    return { kind: 'accepted', answer: m.answer, rank: m.answer.rank, newBest };
  }

  get best(): Answer | null {
    return this.bestAnswer;
  }

  get bestRank(): Rank | null {
    return this.bestAnswer ? this.bestAnswer.rank : null;
  }

  get climb(): number {
    return climbForRank(this.bestRank);
  }
}

export interface PromptResult {
  prompt: string;
  best: Answer | null;
  climb: number;
}

/** A round: a list of prompts played in order, adding up to a final altitude. */
export class Round {
  private index = 0;
  private current: PromptScore | null;
  readonly results: PromptResult[] = [];

  constructor(readonly categories: readonly Category[]) {
    if (categories.length === 0) throw new Error('A round needs at least one prompt');
    this.current = new PromptScore(categories[0]);
  }

  get prompt(): PromptScore | null {
    return this.current;
  }

  get promptNumber(): number {
    return this.index + 1;
  }

  get isOver(): boolean {
    return this.current === null;
  }

  /** Altitude banked from finished prompts. */
  get bankedAltitude(): number {
    return this.results.reduce((sum, r) => sum + r.climb, 0);
  }

  /** Banked altitude plus the climb the current prompt has earned so far. */
  get altitude(): number {
    return this.bankedAltitude + (this.current ? this.current.climb : 0);
  }

  /** Close the current prompt (time ran out) and move to the next one. */
  finishPrompt(): PromptResult {
    if (!this.current) throw new Error('The round is already over');
    const result: PromptResult = {
      prompt: this.current.category.prompt,
      best: this.current.best,
      climb: this.current.climb,
    };
    this.results.push(result);
    this.index += 1;
    this.current = this.index < this.categories.length ? new PromptScore(this.categories[this.index]) : null;
    return result;
  }
}
