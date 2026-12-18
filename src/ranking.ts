import type { Rank } from './types';
import { AnswerMatcher } from './matching';
import type { Answer, Category } from './types';

/** The balloon climbs this far for each rank of a prompt's best answer. */
export const FEET_PER_RANK = 100;
export const MAX_RANK = 7;
/** Prompts in a full round. */
export const PROMPTS_PER_ROUND = 7;
/** Time added for an answer that isn't on the list, and the most a prompt can gain. */
export const WRONG_BONUS_MS = 5_000;
export const MAX_BONUS_MS = 10_000;
/** Refused answers kept per prompt for "Suggest it", and their longest length. */
export const MAX_REFUSED = 10;
export const MAX_REFUSED_CHARS = 80;

/** Feet climbed for a prompt whose best answer has this rank (null = none). */
export function climbForRank(rank: Rank | null): number {
  return rank === null ? 0 : rank * FEET_PER_RANK;
}

export type GuessResult =
  | { kind: 'empty' }
  | { kind: 'unknown'; input: string; bonusMs: number }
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
  private bonusGiven = 0;
  readonly accepted: Answer[] = [];
  /** What the player typed that didn't count, once each, for "Suggest it". */
  readonly refused: string[] = [];

  constructor(readonly category: Category) {
    this.matcher = AnswerMatcher.forCategory(category);
  }

  guess(input: string): GuessResult {
    if (!input.trim()) return { kind: 'empty' };
    const m = this.matcher.match(input);
    if (!m) {
      this.noteRefused(input);
      const bonusMs = Math.min(WRONG_BONUS_MS, MAX_BONUS_MS - this.bonusGiven);
      this.bonusGiven += bonusMs;
      return { kind: 'unknown', input, bonusMs };
    }
    if (this.used.has(m.answer.name)) return { kind: 'duplicate', answer: m.answer };

    this.used.add(m.answer.name);
    this.accepted.push(m.answer);
    const newBest = !this.bestAnswer || m.answer.rank > this.bestAnswer.rank;
    if (newBest) this.bestAnswer = m.answer;
    return { kind: 'accepted', answer: m.answer, rank: m.answer.rank, newBest };
  }

  private noteRefused(input: string): void {
    const text = input.replace(/\s+/g, ' ').trim();
    const seen = this.refused.some((r) => r.toLowerCase() === text.toLowerCase());
    if (text.length <= MAX_REFUSED_CHARS && !seen && this.refused.length < MAX_REFUSED) this.refused.push(text);
  }

  get bonusMs(): number {
    return this.bonusGiven;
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

export interface Hint {
  /** A clue pointing at one of the prompt's most niche answers. */
  clue: string;
  /** The answer the clue points to (must be on the list). */
  answer: string;
}

export interface PromptResult {
  categoryId: string;
  prompt: string;
  best: Answer | null;
  climb: number;
  skipped: boolean;
  /** Answers typed for this prompt that didn't count. */
  refused: string[];
}

/** A round: prompts played in order, adding up to a final altitude. */
export class Round {
  private index = 0;
  private current: PromptScore | null;
  private hintSpent = false;
  readonly results: PromptResult[] = [];

  constructor(
    readonly categories: readonly Category[],
    private readonly hints: Readonly<Record<string, Hint>> = {},
  ) {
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

  /** True while the one hint per round is unused and this prompt has a clue. */
  get canHint(): boolean {
    return !this.hintSpent && this.current !== null && this.current.category.id in this.hints;
  }

  get hintUsed(): boolean {
    return this.hintSpent;
  }

  /** Spend the round's hint on the current prompt. */
  useHint(): Hint | null {
    if (!this.canHint) return null;
    this.hintSpent = true;
    return this.hints[this.current!.category.id];
  }

  /** Time ran out: bank the best answer and move on. */
  finishPrompt(): PromptResult {
    return this.close(false);
  }

  /** The player skipped: move on with no climb for this prompt. */
  skip(): PromptResult {
    return this.close(true);
  }

  private close(skipped: boolean): PromptResult {
    if (!this.current) throw new Error('The round is already over');
    const p = this.current;
    const result: PromptResult = {
      categoryId: p.category.id,
      prompt: p.category.prompt,
      best: skipped ? null : p.best,
      climb: skipped ? 0 : p.climb,
      skipped,
      refused: [...p.refused],
    };
    this.results.push(result);
    this.index += 1;
    this.current = this.index < this.categories.length ? new PromptScore(this.categories[this.index]) : null;
    return result;
  }
}

/** Pick up to `count` different ids in random order. */
export function pickPrompts<T>(ids: readonly T[], count = PROMPTS_PER_ROUND, random = Math.random): T[] {
  const pool = [...ids];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

/**
 * Deals prompts like cards: every prompt comes up once before any repeats,
 * and a round never holds the same prompt twice.
 */
export class PromptDeck<T> {
  private queue: T[] = [];

  constructor(
    private readonly ids: readonly T[],
    private readonly random: () => number = Math.random,
  ) {}

  deal(count = PROMPTS_PER_ROUND): T[] {
    const want = Math.min(count, this.ids.length);
    const hand: T[] = [];
    while (hand.length < want) {
      if (this.queue.length === 0) {
        // A fresh shuffle, minus what's already in this hand.
        this.queue = pickPrompts(
          this.ids.filter((id) => !hand.includes(id)),
          this.ids.length,
          this.random,
        );
      }
      hand.push(this.queue.shift()!);
    }
    return hand;
  }
}
