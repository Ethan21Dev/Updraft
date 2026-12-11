import type { Hint } from '../ranking';

/**
 * One clue per prompt, each pointing at a fairly niche answer that a clue can
 * still bring to mind. Drafted by Claude for Ethan to review (M3). A test checks
 * that each clue's answer is on its list at rank 4 or higher and that the clue
 * doesn't name it. (Rank 4 since the lists grew: their new deep tail is too
 * obscure for a clue to help.)
 */
export const HINTS: Record<string, Hint> = {
  tv_stars: {
    clue: "A tap dancer who played the president's young aide Charlie Young on The West Wing, then Gus on Psych.",
    answer: 'Dulé Hill',
  },
  bands: {
    clue: 'Italian dance trio behind the 1999 hit "Blue (Da Ba Dee)".',
    answer: 'Eiffel 65',
  },
  nba_players: {
    clue: 'The only player with a quadruple-double built on steals, for the Spurs in 1986.',
    answer: 'Alvin Robertson',
  },
  tv_shows: {
    clue: 'A Happy Days spin-off where Robin Williams played an alien from the planet Ork.',
    answer: 'Mork & Mindy',
  },
  world_cities: {
    clue: 'The harbour capital of Saint Barthélemy in the Caribbean, named after a Swedish king.',
    answer: 'Gustavia',
  },
  dog_breeds: {
    clue: 'A Vietnamese island dog with a stripe of hair growing backwards along its spine.',
    answer: 'Phu Quoc Ridgeback',
  },
  movies_1990s: {
    clue: 'Summer 1962: some boys lose a ball signed by Babe Ruth over a fence guarded by a huge dog called the Beast.',
    answer: 'The Sandlot',
  },
  video_games: {
    clue: "A turn-based Game Boy Advance strategy game where Orange Star's commanders battle the Black Hole army.",
    answer: 'Advance Wars',
  },
  singers: {
    clue: "His a cappella 1988 number one told everyone: Don't Worry, Be Happy.",
    answer: 'Bobby McFerrin',
  },
  dinosaurs: {
    clue: 'Its name means "baby dragon" in Chinese, after a famous fossil embryo nicknamed Baby Louie.',
    answer: 'Beibeilong',
  },
  africa_countries: {
    clue: 'A mountain kingdom completely surrounded by South Africa, with all of its land above 1,000 metres.',
    answer: 'Lesotho',
  },
  scientists: {
    clue: 'The DuPont chemist who discovered Teflon by accident in 1938, in a gas cylinder that seemed empty.',
    answer: 'Roy J. Plunkett',
  },
};
