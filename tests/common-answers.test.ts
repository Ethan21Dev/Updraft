import { describe, expect, it } from 'vitest';
import { availableIds, loadCategory, type CategoryId } from '../src/data/catalog';
import { AnswerMatcher } from '../src/matching';

/**
 * Playtest check (M5): answers most players reach for first, typed the way
 * people type them (nicknames, no accents, small typos), must be accepted,
 * and must land on the answer meant, not a namesake.
 */
const COMMON: Record<CategoryId, Array<[typed: string, meant: string]>> = {
  tv_stars: [
    ['Oprah', 'Oprah Winfrey'], ['Ellen DeGeneres', 'Ellen DeGeneres'], ['jimmy fallon', 'Jimmy Fallon'],
    ['Jennifer Aniston', 'Jennifer Aniston'], ['Bryan Cranston', 'Bryan Cranston'], ['Lucille Ball', 'Lucille Ball'],
    ['Steve Carell', 'Steve Carell'], ['David Letterman', 'David Letterman'],
  ],
  bands: [
    ['Beatles', 'The Beatles'], ['queen', 'Queen'], ['Nirvana', 'Nirvana'], ['Coldplay', 'Coldplay'],
    ['Imagine Dragons', 'Imagine Dragons'], ['ACDC', 'AC/DC'], ['Guns and Roses', "Guns N' Roses"],
    ['One Direction', 'One Direction'], ['BTS', 'BTS'], ['Maroon 5', 'Maroon 5'], ['Linkin Park', 'Linkin Park'],
  ],
  nba_players: [
    ['Lebron', 'LeBron James'], ['Michael Jordan', 'Michael Jordan'], ['Jordan', 'Michael Jordan'], ['Zion', 'Zion Williamson'], ['Kobe', 'Kobe Bryant'],
    ['Steph Curry', 'Stephen Curry'], ['Shaq', "Shaquille O'Neal"], ['Kevin Durant', 'Kevin Durant'],
    ['Giannis', 'Giannis Antetokounmpo'], ['Wemby', 'Victor Wembanyama'], ['Larry Bird', 'Larry Bird'],
    ['Luka Doncic', 'Luka Dončić'],
  ],
  tv_shows: [
    ['Friends', 'Friends'], ['The Office', 'The Office'], ['Breaking Bad', 'Breaking Bad'],
    ['Game of Thrones', 'Game of Thrones'], ['Simpsons', 'The Simpsons'], ['Stranger Things', 'Stranger Things'],
    ['Seinfeld', 'Seinfeld'], ['Spongebob', 'SpongeBob SquarePants'], ["Greys Anatomy", "Grey's Anatomy"],
    ['Family Guy', 'Family Guy'],
  ],
  world_cities: [
    ['London', 'London'], ['Paris', 'Paris'], ['Tokyo', 'Tokyo'], ['Toronto', 'Toronto'], ['Sydney', 'Sydney'],
    ['Rome', 'Rome'], ['Dubai', 'Dubai'], ['Mexico City', 'Mexico City'], ['Bogota', 'Bogotá'], ['Rio', 'Rio de Janeiro'],
    // Ethan's playtest: smaller cities, typed without accents or with the country.
    ['Natal', 'Natal'], ['Florianopolis', 'Florianópolis'], ['Santos', 'Santos'], ['Sao Paulo', 'São Paulo'],
    ['Gramado', 'Gramado'], ['Ouro Preto', 'Ouro Preto'], ['Natal, Brazil', 'Natal'], ['Curitiba Brazil', 'Curitiba'],
    ['Malmo', 'Malmö'], ['Tromso', 'Tromsø'], ['Darwin', 'Darwin'], ['Mombasa', 'Mombasa'], ['Zermatt', 'Zermatt'],
    ['St Petersburg', 'Saint Petersburg'],
  ],
  dog_breeds: [
    ['Lab', 'Labrador Retriever'], ['Golden Retriever', 'Golden Retriever'], ['Poodle', 'Poodle'],
    ['Husky', 'Husky'], ['Siberian Husky', 'Siberian Husky'], ['pug', 'Pug'], ['German Shepherd', 'German Shepherd'], ['Corgi', 'Pembroke Welsh Corgi'],
    ['Chihuahua', 'Chihuahua'], ['Maltipoo', 'Maltipoo'], ['Bernedoodle', 'Bernedoodle'], ['wiener dog', 'Dachshund'], ['Beagles', 'Beagle'], ['Pitbull', 'Pit bull'], ['Beagle', 'Beagle'], ['Doberman', 'Dobermann'],
    ['Pomeranian', 'Pomeranian'], ['Dalmatian', 'Dalmatian'],
  ],
  movies_1990s: [
    ['Titanic', 'Titanic'], ['Jurassic Park', 'Jurassic Park'], ['Toy Story', 'Toy Story'], ['Lion King', 'The Lion King'],
    ['The Matrix', 'The Matrix'], ['Forrest Gump', 'Forrest Gump'], ['Home Alone', 'Home Alone'],
    ['Pulp Fiction', 'Pulp Fiction'], ['Fight Club', 'Fight Club'], ['Shawshank Redemption', 'The Shawshank Redemption'],
  ],
  video_games: [
    ['Minecraft', 'Minecraft'], ['Fortnite', 'Fortnite'], ['Tetris', 'Tetris'], ['Pac-Man', 'Pac-Man'],
    ['pacman', 'Pac-Man'], ['Roblox', 'Roblox'], ['Halo', 'Halo'], ['Among Us', 'Among Us'], ['Call of Duty', 'Call of Duty'],
    ['Zelda', 'The Legend of Zelda'], ['Pokemon Go', 'Pokémon Go'], ['Doom', 'Doom'],
  ],
  singers: [
    ['Taylor Swift', 'Taylor Swift'], ['Beyonce', 'Beyoncé'], ['Adele', 'Adele'], ['Drake', 'Drake'],
    ['Rihanna', 'Rihanna'], ['Elvis', 'Elvis Presley'], ['Michael Jackson', 'Michael Jackson'],
    ['Ed Sheeran', 'Ed Sheeran'], ['Billie Eilish', 'Billie Eilish'], ['Bad Bunny', 'Bad Bunny'],
    ['Karol G', 'Karol G'], ['Peso Pluma', 'Peso Pluma'], ['Shakira', 'Shakira'],
  ],
  dinosaurs: [
    ['T rex', 'Tyrannosaurus'], ['Trex', 'Tyrannosaurus'], ['Velociraptor', 'Velociraptor'], ['Triceratops', 'Triceratops'],
    ['Stegosaurus', 'Stegosaurus'], ['Brontosaurus', 'Brontosaurus'], ['Spinosaurus', 'Spinosaurus'],
    ['Ankylosaurus', 'Ankylosaurus'], ['stegasaurus', 'Stegosaurus'],
  ],
  africa_countries: [
    ['Egypt', 'Egypt'], ['Nigeria', 'Nigeria'], ['Kenya', 'Kenya'], ['Morocco', 'Morocco'], ['Madagascar', 'Madagascar'],
    ['Ivory Coast', 'Ivory Coast'], ["Cote d'Ivoire", 'Ivory Coast'], ['Swaziland', 'Eswatini'], ['Gambia', 'The Gambia'],
    ['DRC', 'Democratic Republic of the Congo'], ['South Africa', 'South Africa'],
  ],
  scientists: [
    ['Einstein', 'Albert Einstein'], ['Isaac Newton', 'Isaac Newton'], ['Tesla', 'Nikola Tesla'],
    ['Darwin', 'Charles Darwin'], ['Marie Curie', 'Marie Curie'], ['Galileo', 'Galileo Galilei'],
    ['Stephen Hawking', 'Stephen Hawking'], ['Thomas Edison', 'Thomas Edison'], ['Bill Nye', 'Bill Nye'],
    ['Oppenheimer', 'J. Robert Oppenheimer'],
  ],
};

describe('common answers are accepted', () => {
  it('covers every prompt', () => {
    expect(Object.keys(COMMON).sort()).toEqual([...availableIds()].sort());
  });

  for (const id of Object.keys(COMMON) as CategoryId[]) {
    it(id, async () => {
      const matcher = AnswerMatcher.forCategory(await loadCategory(id));
      const wrong = COMMON[id]
        .map(([typed, meant]) => [typed, meant, matcher.match(typed)?.answer.name ?? 'nothing'])
        .filter(([, meant, got]) => got !== meant)
        .map(([typed, meant, got]) => `"${typed}" -> ${got} (meant ${meant})`);
      expect(wrong).toEqual([]);
    });
  }
});

/** Things players will try that don't answer the prompt, and must not slip in as a "typo" of something that does. */
const WRONG: Record<CategoryId, string[]> = {
  tv_stars: ['Tom Cruise', 'Leonardo DiCaprio'],
  bands: ['Taylor Swift', 'Elvis', 'Drake'],
  nba_players: ['Tom Brady', 'Messi', 'Babe Ruth'],
  tv_shows: ['Titanic', 'Star Wars', 'Netflix'],
  world_cities: ['New York', 'Chicago', 'Boston', 'Miami', 'France', 'Europe', 'Brazil', 'New York, USA', 'LA'],
  dog_breeds: ['Cat', 'Wolf', 'Fox', 'Hyena'],
  movies_1990s: ['Avatar', 'Inception', 'Frozen', 'Barbie', 'Friends'],
  video_games: ['Xbox', 'PlayStation', 'Chess', 'Steam'],
  singers: ['Beethoven', 'Coldplay'],
  dinosaurs: ['Pterodactyl', 'Godzilla', 'Mammoth', 'Megalodon', 'Dodo'],
  africa_countries: ['Dubai', 'Brazil', 'India', 'Oman', 'Yemen'],
  scientists: ['Bill Gates', 'Elon Musk', 'Shakespeare', 'Mozart'],
};

describe('wrong answers are rejected', () => {
  for (const id of Object.keys(WRONG) as CategoryId[]) {
    it(id, async () => {
      const matcher = AnswerMatcher.forCategory(await loadCategory(id));
      const accepted = WRONG[id].filter((w) => matcher.match(w)).map((w) => `"${w}" -> ${matcher.match(w)!.answer.name}`);
      expect(accepted).toEqual([]);
    });
  }
});
