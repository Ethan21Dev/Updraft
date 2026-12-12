/** A niche rank: 1 = most well known, 7 = most obscure. */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface Answer {
  /** Display name, e.g. "Tyrannosaurus". */
  name: string;
  /** Other accepted spellings: nicknames, short forms, common misspellings. */
  aliases: string[];
  rank: Rank;
}

export interface Category {
  id: string;
  /** The prompt shown to the player, e.g. "Name a dinosaur". */
  prompt: string;
  answers: Answer[];
  /**
   * Things players type that don't answer the prompt but sit close to an
   * answer (US cities and country names for "a city outside the US"). They
   * never count, even as a typo of something else.
   */
  reject?: string[];
}
