import type { Category } from '../types';
import { dinosaurs as handMadeDinosaurs } from './dinosaurs';

/** Every prompt. Each has a generated list in ./categories/<id>.json. */
export const CATALOG = [
  { id: 'tv_stars', prompt: 'Name a TV star' },
  { id: 'bands', prompt: 'Name a band' },
  { id: 'nba_players', prompt: 'Name an NBA player' },
  { id: 'tv_shows', prompt: 'Name a TV show' },
  { id: 'world_cities', prompt: 'Name a city outside the US' },
  { id: 'dog_breeds', prompt: 'Name a dog breed' },
  { id: 'movies_1990s', prompt: 'Name a movie from the 1990s' },
  { id: 'video_games', prompt: 'Name a video game' },
  { id: 'singers', prompt: 'Name a singer' },
  { id: 'dinosaurs', prompt: 'Name a dinosaur' },
  { id: 'africa_countries', prompt: 'Name a country in Africa' },
  { id: 'scientists', prompt: 'Name a famous scientist' },
  { id: 'nfl_players', prompt: 'Name an NFL player' },
  { id: 'mlb_players', prompt: 'Name an MLB player' },
  { id: 'nhl_players', prompt: 'Name an NHL player' },
  { id: 'soccer_players', prompt: 'Name a soccer player' },
  { id: 'tennis_players', prompt: 'Name a tennis player' },
  { id: 'boxers', prompt: 'Name a boxer' },
  { id: 'wrestlers', prompt: 'Name a pro wrestler' },
  { id: 'f1_drivers', prompt: 'Name a Formula 1 driver' },
  { id: 'sports', prompt: 'Name a sport' },
  { id: 'soccer_clubs', prompt: 'Name a soccer club' },
  { id: 'rappers', prompt: 'Name a rapper' },
  { id: 'comedians', prompt: 'Name a comedian' },
  { id: 'movie_stars', prompt: 'Name a movie star' },
  { id: 'film_directors', prompt: 'Name a film director' },
  { id: 'youtubers', prompt: 'Name a YouTuber' },
  { id: 'songs', prompt: 'Name a song' },
  { id: 'albums', prompt: 'Name an album' },
  { id: 'movies_1980s', prompt: 'Name a movie from the 1980s' },
  { id: 'movies_2000s', prompt: 'Name a movie from the 2000s' },
  { id: 'movies_2010s', prompt: 'Name a movie from the 2010s' },
  { id: 'animated_movies', prompt: 'Name an animated movie' },
  { id: 'horror_movies', prompt: 'Name a horror movie' },
  { id: 'anime', prompt: 'Name an anime' },
  { id: 'cartoons', prompt: 'Name a cartoon' },
  { id: 'superheroes', prompt: 'Name a superhero' },
  { id: 'nintendo_games', prompt: 'Name a Nintendo game' },
  { id: 'board_games', prompt: 'Name a board game' },
  { id: 'authors', prompt: 'Name a famous author' },
  { id: 'painters', prompt: 'Name a painter' },
  { id: 'books', prompt: 'Name a famous book' },
  { id: 'paintings', prompt: 'Name a famous painting' },
  { id: 'gods', prompt: 'Name a god or goddess' },
  { id: 'wars', prompt: 'Name a war' },
  { id: 'instruments', prompt: 'Name a musical instrument' },
  { id: 'programming_languages', prompt: 'Name a programming language' },
  { id: 'birds', prompt: 'Name a bird' },
  { id: 'mammals', prompt: 'Name a mammal' },
  { id: 'horse_breeds', prompt: 'Name a horse breed' },
  { id: 'rivers', prompt: 'Name a river' },
  { id: 'mountains', prompt: 'Name a mountain' },
  { id: 'islands', prompt: 'Name an island' },
  { id: 'volcanoes', prompt: 'Name a volcano' },
  { id: 'us_cities', prompt: 'Name a US city' },
  { id: 'countries', prompt: 'Name a country' },
  { id: 'cheeses', prompt: 'Name a cheese' },
  { id: 'restaurant_chains', prompt: 'Name a restaurant chain' },
  { id: 'chemical_elements', prompt: 'Name a chemical element' },
  { id: 'car_brands', prompt: 'Name a car brand' },
] as const;

export type CategoryId = (typeof CATALOG)[number]['id'];

// Each category file becomes its own chunk, loaded only when its prompt comes up.
const files = import.meta.glob<Category>('./categories/*.json', { import: 'default' });

const pathFor = (id: string) => `./categories/${id}.json`;

/** Categories that can be played: those with a built list, plus the M1 hand-made dinosaurs. */
export function availableIds(): CategoryId[] {
  return CATALOG.map((c) => c.id).filter((id) => pathFor(id) in files || id === 'dinosaurs');
}

const cache = new Map<string, Promise<Category>>();

export function loadCategory(id: CategoryId): Promise<Category> {
  let p = cache.get(id);
  if (!p) {
    const loader = files[pathFor(id)];
    if (loader) p = loader();
    else if (id === 'dinosaurs') p = Promise.resolve(handMadeDinosaurs);
    else p = Promise.reject(new Error(`No answer list for ${id}`));
    cache.set(id, p);
  }
  return p;
}
