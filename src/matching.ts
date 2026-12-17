import type { Answer, Category } from './types';

/** Standalone Roman numerals read as numbers, so "Final Fantasy 7" finds "Final Fantasy VII". */
const ROMAN: Record<string, string> = {
  ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9', xi: '11', xii: '12', xiii: '13',
  xiv: '14', xv: '15', xvi: '16',
};
/** Short forms read as the full word: "St Petersburg", "Mt Fuji", "Dr. Dre". */
const SHORT: Record<string, string> = { st: 'saint', ste: 'sainte', mt: 'mount', ft: 'fort', dr: 'doctor' };

/**
 * Turn free text into a comparison key: lower case, accents removed,
 * "&" read as "and", a leading "the" dropped, short forms and Roman numerals
 * spelled one way, and everything that isn't a letter or digit removed
 * (so "T-Rex", "t rex" and "TRex" all become "trex").
 */
export function normalize(text: string): string {
  let s = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ßæœøđł]/gi, (c) => ({ ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ł: 'l' })[c.toLowerCase()] ?? c)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\+/g, ' plus ')
    .replace(/#/g, ' sharp ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  s = s.replace(/^the /, '');
  s = s
    .split(' ')
    .map((w) => SHORT[w] ?? ROMAN[w] ?? w)
    .join(' ');
  return s.replace(/ /g, '');
}

/**
 * Other ways to read a typed answer when it doesn't match as written: the
 * singular or plural ("Beagles", "Black Eyed Pea"), and the part before a
 * place or note ("Natal, Brazil", "Natal in Brazil", "Lyon (France)").
 */
export function variants(input: string): string[] {
  const out: string[] = [];
  const add = (text: string) => {
    const key = normalize(text);
    if (key && !out.includes(key)) out.push(key);
  };
  const base = normalize(input);
  if (base.endsWith('es')) add(input.replace(/es\s*$/i, ''));
  if (base.endsWith('s')) add(input.replace(/s\s*$/i, ''));
  else add(`${input}s`);
  const head = input.split(/,|\(|\s+-\s+|\s+in\s+|\s+from\s+/i)[0];
  if (head.trim() && normalize(head) !== base) add(head);
  return out.filter((k) => k !== base);
}

/**
 * Edit distance where an insertion, deletion, substitution or swap of two
 * neighbouring letters each cost 1 (optimal string alignment). Stops early and
 * returns max + 1 once the distance is known to exceed `max`.
 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = b.length;
  let prevPrev: number[] = new Array(n + 1).fill(0);
  let prev: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = new Array(n + 1);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prevPrev[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prevPrev = prev;
    prev = cur;
  }
  return prev[n];
}

/** Length of the longest ending two strings share, e.g. "saurus". */
export function sharedSuffixLength(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

/**
 * How many typos to allow between a guess and a listed name. The budget comes
 * from the part of the two keys that differs before any shared ending, so a
 * common suffix like "saurus" or "ceratops" can't make two different names
 * ("Mosasaurus", "Maiasaurus") look like typos of each other.
 */
export function typoBudget(guess: string, listed: string): number {
  const shared = sharedSuffixLength(guess, listed);
  return allowedTypos(Math.min(guess.length, listed.length) - shared);
}

/** How many typos a key of this length may have and still count. */
export function allowedTypos(keyLength: number): number {
  if (keyLength < 4) return 0;
  if (keyLength < 6) return 1;
  if (keyLength < 10) return 2;
  return 3;
}

export interface MatchResult {
  answer: Answer;
  /** True when the text matched a name or alias exactly (after normalizing). */
  exact: boolean;
  distance: number;
}

/** Matches typed answers against one category's names and aliases. */
export class AnswerMatcher {
  private readonly exact = new Map<string, Answer>();
  private readonly keys: Array<{ key: string; answer: Answer; strictness: number }> = [];
  private readonly reject: Set<string>;

  /** `deep`: answers from this index on are the niche tail (see Category.deep). */
  constructor(answers: readonly Answer[], reject: readonly string[] = [], deep = Infinity) {
    this.reject = new Set(reject.map(normalize));
    answers.forEach((answer, index) => {
      [answer.name, ...answer.aliases].forEach((text, i) => {
        const key = normalize(text);
        if (!key) return;
        const existing = this.exact.get(key);
        // If two answers share a key, keep the better known one (lower rank).
        if (!existing || answer.rank < existing.rank) this.exact.set(key, answer);
        // A deep-tail alias (often a bare surname) must be typed exactly.
        const strictness = index >= deep ? (i > 0 ? Infinity : 1) : i > 0 ? 1 : 0;
        this.keys.push({ key, answer, strictness });
      });
    });
  }

  static forCategory(category: Category): AnswerMatcher {
    return new AnswerMatcher(category.answers, category.reject, category.deep ?? Infinity);
  }

  /** Returns the answer the text refers to, or null if it isn't recognized. */
  match(input: string): MatchResult | null {
    const key = normalize(input);
    if (!key) return null;
    if (this.reject.has(key) || variants(input).some((v) => this.reject.has(v))) return null;

    const hit = this.exact.get(key);
    if (hit) return { answer: hit, exact: true, distance: 0 };
    for (const alt of variants(input)) {
      const other = this.exact.get(alt);
      if (other) return { answer: other, exact: true, distance: 0 };
    }

    if (key.length < 4) return null;

    let best: MatchResult | null = null;
    for (const entry of this.keys) {
      // People rarely mistype the first letter, and allowing it lets unrelated
      // names match ("Boston" is two letters from "Rostov").
      if (entry.key[0] !== key[0]) continue;
      // Aliases (old names, spellings, nicknames) get one typo fewer than the
      // main name, so a near miss of an obscure alias ("Bospor" for Kerch)
      // can't pass for a different answer ("Boston"). A deep-tail name gets
      // one typo fewer too, and its aliases none.
      const max = typoBudget(key, entry.key) - entry.strictness;
      if (max <= 0) continue;
      const d = editDistance(key, entry.key, max);
      if (d > max) continue;
      // Closest wins; on a tie, prefer the better known answer so a typo never
      // earns more than a correctly spelled guess would.
      if (!best || d < best.distance || (d === best.distance && entry.answer.rank < best.answer.rank)) {
        best = { answer: entry.answer, exact: false, distance: d };
      }
    }
    return best;
  }
}
