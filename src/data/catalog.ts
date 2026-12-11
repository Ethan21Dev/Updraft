import type { Category } from '../types';
import { dinosaurs as handMadeDinosaurs } from './dinosaurs';

/** The 12 v1 prompts. Each has a generated list in ./categories/<id>.json (M2). */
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
