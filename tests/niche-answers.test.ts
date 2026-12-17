import { describe, expect, it } from 'vitest';
import { AnswerMatcher } from '../src/matching';
import type { Category } from '../src/types';

const files = import.meta.glob<Category>('../src/data/categories/*.json', { import: 'default', eager: true });

/**
 * Niche but right answers that the lists refused before their deep tails
 * (Dec 17: Ethan's friends had niche answers refused). Each must count.
 */
const NICHE: Record<string, string[]> = {
  albums: ["Madvillainy"],
  animated_movies: ["The Iron Giant", "The Mitchells vs the Machines"],
  anime: ["Mob Psycho 100", "Mushishi", "Made in Abyss", "FLCL", "Haikyuu", "Dorohedoro"],
  authors: ["Jeff VanderMeer", "Ted Chiang"],
  bands: ["Black Midi", "Car Seat Headrest", "Slint", "Black Country New Road", "King Gizzard", "Khruangbin", "Boris", "Mineral", "Have a Nice Life"],
  birds: ["Great potoo"],
  board_games: ["Azul", "Coup"],
  books: ["Piranesi", "Exhalation"],
  car_brands: ["Rimac", "Lada"],
  cheeses: ["Halloumi"],
  comedians: ["Maria Bamford", "Stavros Halkias"],
  dog_breeds: ["Catahoula", "Bergamasco"],
  film_directors: ["Hal Hartley", "Lynne Ramsay"],
  horror_movies: ["Terrifier"],
  instruments: ["Kalimba"],
  islands: ["Tristan da Cunha", "Kerguelen", "Svalbard", "Fernando de Noronha"],
  mlb_players: ["Moonlight Graham", "Mark Fidrych"],
  movie_stars: ["Lakeith Stanfield", "Jesse Plemons"],
  nhl_players: ["Connor Bedard"],
  nintendo_games: ["Wario Ware"],
  restaurant_chains: ["Torchy's Tacos"],
  rivers: ["Pecos River"],
  scientists: ["Srinivasa Ramanujan"],
  singers: ["Weyes Blood", "Mitski", "Elliott Smith", "Nick Drake", "Clairo", "Sufjan Stevens"],
  soccer_clubs: ["Boca Juniors"],
  soccer_players: ["Jimmy Bullard"],
  sports: ["Chess boxing", "Jai alai", "Quidditch"],
  superheroes: ["Squirrel Girl"],
  tv_shows: ["Halt and Catch Fire", "Freaks and Geeks"],
  tv_stars: ["Danny McBride", "Kaitlin Olson", "Charlie Day", "Glenn Howerton", "Rob McElhenney"],
  us_cities: ["Odessa"],
  video_games: ["Baba Is You"],
  wars: ["Emu War"],
};

describe('niche answers count', () => {
  for (const [id, guesses] of Object.entries(NICHE)) {
    it(id, () => {
      const category = files[`../src/data/categories/${id}.json`];
      const matcher = AnswerMatcher.forCategory(category);
      const missed = guesses.filter((g) => !matcher.match(g));
      expect(missed).toEqual([]);
    });
  }
});
