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
  nfl_players: [
    ['Tom Brady', 'Tom Brady'], ['Mahomes', 'Patrick Mahomes'], ['Travis Kelce', 'Travis Kelce'], ['Jerry Rice', 'Jerry Rice'],
    ['Peyton Manning', 'Peyton Manning'], ['Lamar Jackson', 'Lamar Jackson'], ['Joe Burrow', 'Joe Burrow'], ['Barry Sanders', 'Barry Sanders'],
  ],
  mlb_players: [
    ['Babe Ruth', 'Babe Ruth'], ['Ohtani', 'Shohei Ohtani'], ['Derek Jeter', 'Derek Jeter'], ['Aaron Judge', 'Aaron Judge'],
    ['Jackie Robinson', 'Jackie Robinson'], ['Mike Trout', 'Mike Trout'], ['Hank Aaron', 'Hank Aaron'], ['Ken Griffey Jr', 'Ken Griffey Jr.'],
  ],
  nhl_players: [
    ['Gretzky', 'Wayne Gretzky'], ['Sidney Crosby', 'Sidney Crosby'], ['Ovechkin', 'Alexander Ovechkin'], ['Mario Lemieux', 'Mario Lemieux'],
    ['Connor McDavid', 'Connor McDavid'], ['Bobby Orr', 'Bobby Orr'], ['Gordie Howe', 'Gordie Howe'],
  ],
  soccer_players: [
    ['Messi', 'Lionel Messi'], ['Cristiano Ronaldo', 'Cristiano Ronaldo'], ['CR7', 'Cristiano Ronaldo'], ['Neymar', 'Neymar'],
    ['Pele', 'Pelé'], ['Maradona', 'Diego Maradona'], ['Mbappe', 'Kylian Mbappé'], ['Zidane', 'Zinedine Zidane'], ['David Beckham', 'David Beckham'],
  ],
  tennis_players: [
    ['Serena Williams', 'Serena Williams'], ['Federer', 'Roger Federer'], ['Nadal', 'Rafael Nadal'], ['Djokovic', 'Novak Djokovic'],
    ['Andre Agassi', 'Andre Agassi'], ['Coco Gauff', 'Coco Gauff'],
  ],
  boxers: [
    ['Muhammad Ali', 'Muhammad Ali'], ['Mike Tyson', 'Mike Tyson'], ['Floyd Mayweather', 'Floyd Mayweather Jr.'],
    ['Manny Pacquiao', 'Manny Pacquiao'], ['Rocky Marciano', 'Rocky Marciano'], ['George Foreman', 'George Foreman'],
  ],
  wrestlers: [
    ['The Rock', 'Dwayne Johnson'], ['John Cena', 'John Cena'], ['Hulk Hogan', 'Hulk Hogan'], ['Stone Cold', 'Stone Cold Steve Austin'],
    ['Undertaker', 'The Undertaker'], ['Ric Flair', 'Ric Flair'],
  ],
  f1_drivers: [
    ['Lewis Hamilton', 'Lewis Hamilton'], ['Verstappen', 'Max Verstappen'], ['Michael Schumacher', 'Michael Schumacher'],
    ['Ayrton Senna', 'Ayrton Senna'], ['Alonso', 'Fernando Alonso'], ['Niki Lauda', 'Niki Lauda'], ['Lando Norris', 'Lando Norris'],
  ],
  sports: [
    ['Soccer', 'Association football'], ['Basketball', 'Basketball'], ['Baseball', 'Baseball'], ['Tennis', 'Tennis'],
    ['Golf', 'Golf'], ['Curling', 'Curling'], ['Volleyball', 'Volleyball'], ['Cricket', 'Cricket'],
  ],
  soccer_clubs: [
    ['Real Madrid', 'Real Madrid CF'], ['Barcelona', 'FC Barcelona'], ['Man United', 'Manchester United F.C.'],
    ['Liverpool', 'Liverpool F.C.'], ['Chelsea', 'Chelsea F.C.'], ['Bayern Munich', 'FC Bayern Munich'], ['Juventus', 'Juventus FC'],
  ],
  rappers: [
    ['Eminem', 'Eminem'], ['Drake', 'Drake'], ['Kendrick Lamar', 'Kendrick Lamar'], ['Tupac', 'Tupac Shakur'],
    ['Snoop Dogg', 'Snoop Dogg'], ['Jay-Z', 'Jay-Z'], ['Nicki Minaj', 'Nicki Minaj'], ['50 Cent', '50 Cent'],
  ],
  comedians: [
    ['Kevin Hart', 'Kevin Hart'], ['Dave Chappelle', 'Dave Chappelle'], ['Robin Williams', 'Robin Williams'],
    ['Jerry Seinfeld', 'Jerry Seinfeld'], ['Chris Rock', 'Chris Rock'], ['Eddie Murphy', 'Eddie Murphy'],
  ],
  movie_stars: [
    ['Tom Hanks', 'Tom Hanks'], ['Leonardo DiCaprio', 'Leonardo DiCaprio'], ['Brad Pitt', 'Brad Pitt'], ['Meryl Streep', 'Meryl Streep'],
    ['Tom Cruise', 'Tom Cruise'], ['Will Smith', 'Will Smith'], ['Denzel Washington', 'Denzel Washington'],
  ],
  film_directors: [
    ['Steven Spielberg', 'Steven Spielberg'], ['Christopher Nolan', 'Christopher Nolan'], ['Tarantino', 'Quentin Tarantino'],
    ['Martin Scorsese', 'Martin Scorsese'], ['Alfred Hitchcock', 'Alfred Hitchcock'], ['Tim Burton', 'Tim Burton'],
  ],
  youtubers: [
    ['MrBeast', 'MrBeast'], ['Mr Beast', 'MrBeast'], ['PewDiePie', 'PewDiePie'], ['Markiplier', 'Markiplier'], ['Logan Paul', 'Logan Paul'],
    ['KSI', 'KSI'], ['Mark Rober', 'Mark Rober'],
  ],
  songs: [
    ['Bohemian Rhapsody', 'Bohemian Rhapsody'], ['Thriller', 'Thriller'], ['Billie Jean', 'Billie Jean'], ['Hey Jude', 'Hey Jude'],
    ['Imagine', 'Imagine'], ['Despacito', 'Despacito'], ['Smells Like Teen Spirit', 'Smells Like Teen Spirit'],
  ],
  albums: [
    ['Thriller', 'Thriller'], ['Abbey Road', 'Abbey Road'], ['Nevermind', 'Nevermind'], ['Dark Side of the Moon', 'The Dark Side of the Moon'],
    ['Rumours', 'Rumours'], ['Back in Black', 'Back in Black'],
  ],
  movies_1980s: [
    ['ET', 'E.T. the Extra-Terrestrial'], ['Back to the Future', 'Back to the Future'], ['The Breakfast Club', 'The Breakfast Club'],
    ['Ghostbusters', 'Ghostbusters'], ['Top Gun', 'Top Gun'], ['The Goonies', 'The Goonies'], ['Die Hard', 'Die Hard'],
  ],
  movies_2000s: [
    ['Shrek', 'Shrek'], ['The Dark Knight', 'The Dark Knight'], ['Finding Nemo', 'Finding Nemo'], ['Avatar', 'Avatar'],
    ['Gladiator', 'Gladiator'], ['Mean Girls', 'Mean Girls'], ['Napoleon Dynamite', 'Napoleon Dynamite'],
  ],
  movies_2010s: [
    ['Inception', 'Inception'], ['Frozen', 'Frozen'], ['Black Panther', 'Black Panther'], ['Get Out', 'Get Out'],
    ['Interstellar', 'Interstellar'], ['Parasite', 'Parasite'], ['Moana', 'Moana'],
  ],
  animated_movies: [
    ['Toy Story', 'Toy Story'], ['Frozen', 'Frozen'], ['Shrek', 'Shrek'], ['The Lion King', 'The Lion King'],
    ['Finding Nemo', 'Finding Nemo'], ['Spirited Away', 'Spirited Away'], ['Coco', 'Coco'],
  ],
  horror_movies: [
    ['The Exorcist', 'The Exorcist'], ['Halloween', 'Halloween'], ['Scream', 'Scream'], ['The Shining', 'The Shining'],
    ['Get Out', 'Get Out'], ['A Nightmare on Elm Street', 'A Nightmare on Elm Street'], ['The Conjuring', 'The Conjuring'],
  ],
  anime: [
    ['Naruto', 'Naruto'], ['One Piece', 'One Piece'], ['Attack on Titan', 'Attack on Titan'], ['Death Note', 'Death Note'],
    ['Demon Slayer', 'Demon Slayer: Kimetsu no Yaiba'], ['Sailor Moon', 'Sailor Moon'],
  ],
  cartoons: [
    ['SpongeBob', 'SpongeBob SquarePants'], ['The Simpsons', 'The Simpsons'], ['Family Guy', 'Family Guy'],
    ['Adventure Time', 'Adventure Time'], ['Rick and Morty', 'Rick and Morty'], ['Gravity Falls', 'Gravity Falls'],
  ],
  superheroes: [
    ['Superman', 'Superman'], ['Batman', 'Batman'], ['Spider-Man', 'Spider-Man'], ['Spiderman', 'Spider-Man'], ['Iron Man', 'Iron Man'],
    ['Wonder Woman', 'Wonder Woman'], ['Captain America', 'Captain America'], ['Deadpool', 'Deadpool'],
  ],
  nintendo_games: [
    ['Super Mario Bros', 'Super Mario Bros.'], ['Animal Crossing', 'Animal Crossing'], ['Mario Kart 8', 'Mario Kart 8'],
    ['Super Smash Bros', 'Super Smash Bros.'], ['Donkey Kong', 'Donkey Kong'], ['Splatoon', 'Splatoon'],
  ],
  board_games: [
    ['Monopoly', 'Monopoly'], ['Chess', 'Chess'], ['Scrabble', 'Scrabble'], ['Clue', 'Cluedo'], ['Catan', 'Catan'],
    ['Risk', 'Risk'], ['Candy Land', 'Candy Land'],
  ],
  authors: [
    ['Shakespeare', 'William Shakespeare'], ['Stephen King', 'Stephen King'], ['JK Rowling', 'J. K. Rowling'],
    ['Mark Twain', 'Mark Twain'], ['Jane Austen', 'Jane Austen'], ['Hemingway', 'Ernest Hemingway'], ['Tolkien', 'J. R. R. Tolkien'],
  ],
  painters: [
    ['Van Gogh', 'Vincent van Gogh'], ['Picasso', 'Pablo Picasso'], ['Monet', 'Claude Monet'], ['Frida Kahlo', 'Frida Kahlo'],
    ['Rembrandt', 'Rembrandt'], ['Salvador Dali', 'Salvador Dalí'],
  ],
  books: [
    ['To Kill a Mockingbird', 'To Kill a Mockingbird'], ['1984', 'Nineteen Eighty-Four'], ['The Great Gatsby', 'The Great Gatsby'],
    ['Pride and Prejudice', 'Pride and Prejudice'], ['Moby Dick', 'Moby-Dick'], ['The Hobbit', 'The Hobbit'],
  ],
  paintings: [
    ['Mona Lisa', 'Mona Lisa'], ['The Starry Night', 'The Starry Night'], ['The Scream', 'The Scream'], ['The Last Supper', 'The Last Supper'],
    ['Girl with a Pearl Earring', 'Girl with a Pearl Earring'], ['Guernica', 'Guernica'],
  ],
  gods: [
    ['Zeus', 'Zeus'], ['Thor', 'Thor'], ['Odin', 'Odin'], ['Poseidon', 'Poseidon'], ['Athena', 'Athena'], ['Anubis', 'Anubis'], ['Shiva', 'Shiva'],
  ],
  wars: [
    ['World War II', 'World War II'], ['WW1', 'World War I'], ['Vietnam War', 'Vietnam War'], ['Korean War', 'Korean War'],
    ['American Civil War', 'American Civil War'], ['War of 1812', 'War of 1812'],
  ],
  instruments: [
    ['Piano', 'Piano'], ['Guitar', 'Guitar'], ['Violin', 'Violin'], ['Trumpet', 'Trumpet'], ['Flute', 'Flute'],
    ['Saxophone', 'Saxophone'], ['Ukulele', 'Ukulele'],
  ],
  programming_languages: [
    ['Python', 'Python'], ['JavaScript', 'JavaScript'], ['Java', 'Java'], ['C++', 'C++'], ['C#', 'C Sharp'], ['Rust', 'Rust'], ['Ruby', 'Ruby'], ['PHP', 'PHP'],
  ],
  birds: [
    ['Bald eagle', 'Bald eagle'], ['Flamingo', 'Flamingo'], ['Ostrich', 'Ostrich'], ['Blue jay', 'Blue jay'],
    ['Hummingbird', 'Hummingbird'], ['Penguin', 'Penguin'], ['Owl', 'Owl'],
  ],
  mammals: [
    ['Lion', 'Lion'], ['Tiger', 'Tiger'], ['Giraffe', 'Giraffe'], ['Kangaroo', 'Kangaroo'], ['Giant panda', 'Giant panda'],
    ['Elephant', 'Elephant'], ['Cheetah', 'Cheetah'],
  ],
  horse_breeds: [
    ['Arabian', 'Arabian horse'], ['Thoroughbred', 'Thoroughbred'], ['Clydesdale', 'Clydesdale horse'], ['Mustang', 'Mustang'],
    ['Appaloosa', 'Appaloosa'], ['Friesian', 'Friesian horse'],
  ],
  rivers: [
    ['Amazon', 'Amazon River'], ['Nile', 'Nile'], ['Mississippi', 'Mississippi River'], ['Thames', 'River Thames'],
    ['Danube', 'Danube'], ['Yangtze', 'Yangtze'], ['Ganges', 'Ganges'],
  ],
  mountains: [
    ['Mount Everest', 'Mount Everest'], ['Everest', 'Mount Everest'], ['K2', 'K2'], ['Mont Blanc', 'Mont Blanc'],
    ['Matterhorn', 'Matterhorn'], ['Denali', 'Denali'], ['Ben Nevis', 'Ben Nevis'],
  ],
  islands: [
    ['Greenland', 'Greenland'], ['Madagascar', 'Madagascar'], ['Bali', 'Bali'], ['Santorini', 'Santorini'], ['Sicily', 'Sicily'],
    ['Tasmania', 'Tasmania'], ['Manhattan', 'Manhattan'],
  ],
  volcanoes: [
    ['Vesuvius', 'Mount Vesuvius'], ['Mount St. Helens', 'Mount St. Helens'], ['Mount Etna', 'Mount Etna'], ['Krakatoa', 'Krakatoa'],
    ['Kilauea', 'Kīlauea'], ['Mauna Loa', 'Mauna Loa'], ['Mount Fuji', 'Mount Fuji'],
  ],
  us_cities: [
    ['New York City', 'New York City'], ['NYC', 'New York City'], ['LA', 'Los Angeles'], ['Chicago', 'Chicago'], ['Houston', 'Houston'],
    ['Miami', 'Miami'], ['Seattle', 'Seattle'], ['Vegas', 'Las Vegas'], ['Nashville', 'Nashville'],
  ],
  countries: [
    ['USA', 'United States'], ['Canada', 'Canada'], ['Mexico', 'Mexico'], ['Brazil', 'Brazil'], ['UK', 'United Kingdom'],
    ['Japan', 'Japan'], ['Ivory Coast', 'Ivory Coast'], ['Czechia', 'Czech Republic'],
  ],
  cheeses: [
    ['Cheddar', 'Cheddar'], ['Brie', 'Brie'], ['Mozzarella', 'Mozzarella'], ['Gouda', 'Gouda cheese'],
    ['Parmesan', 'Parmesan'], ['Feta', 'Feta'], ['Camembert', 'Camembert'],
  ],
  restaurant_chains: [
    ["McDonald's", "McDonald's"], ['McDonalds', "McDonald's"], ['Burger King', 'Burger King'], ['KFC', 'KFC'], ['Taco Bell', 'Taco Bell'],
    ["Wendy's", "Wendy's"], ['Chick-fil-A', 'Chick-fil-A'], ['Subway', 'Subway'],
  ],
  chemical_elements: [
    ['Oxygen', 'Oxygen'], ['Hydrogen', 'Hydrogen'], ['Carbon', 'Carbon'], ['Gold', 'Gold'], ['Iron', 'Iron'], ['Helium', 'Helium'],
    ['Aluminum', 'Aluminium'], ['Uranium', 'Uranium'],
  ],
  car_brands: [
    ['Toyota', 'Toyota'], ['Ford', 'Ford Motor Company'], ['BMW', 'BMW'], ['Mercedes-Benz', 'Mercedes-Benz'], ['Benz', 'Mercedes-Benz'], ['Tesla', 'Tesla, Inc.'],
    ['Ferrari', 'Ferrari'], ['Chevy', 'Chevrolet'], ['Porsche', 'Porsche'],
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
  tv_stars: ['Albert Einstein', 'Napoleon'],
  bands: ['Taylor Swift', 'Elvis', 'Drake'],
  nba_players: ['Tom Brady', 'Messi', 'Babe Ruth'],
  tv_shows: ['Star Wars', 'Netflix', 'Pikachu'],
  world_cities: ['New York', 'Chicago', 'Boston', 'Miami', 'France', 'Europe', 'Brazil', 'New York, USA', 'LA'],
  dog_breeds: ['Cat', 'Wolf', 'Fox', 'Hyena'],
  movies_1990s: ['Avatar', 'Inception', 'Frozen', 'Barbie', 'Oppenheimer'],
  video_games: ['Xbox', 'PlayStation', 'Chess', 'Steam'],
  singers: ['Beethoven', 'Coldplay'],
  dinosaurs: ['Pterodactyl', 'Godzilla', 'Mammoth', 'Megalodon', 'Dodo'],
  africa_countries: ['Dubai', 'Brazil', 'India', 'Oman', 'Yemen'],
  scientists: ['Bill Gates', 'Elon Musk', 'Shakespeare', 'Mozart'],
  nfl_players: ['LeBron James', 'Messi', 'Wayne Gretzky'],
  mlb_players: ['Tom Brady', 'LeBron James', 'Messi'],
  nhl_players: ['Tom Brady', 'LeBron James', 'Messi'],
  soccer_players: ['Tom Brady', 'Michael Jordan', 'Tiger Woods'],
  tennis_players: ['Tiger Woods', 'Messi', 'Tom Brady'],
  boxers: ['Tom Brady', 'LeBron James', 'Messi'],
  wrestlers: ['Tom Brady', 'Messi', 'Serena Williams'],
  f1_drivers: ['Messi', 'Tom Brady', 'Tiger Woods'],
  sports: ['Nike', 'ESPN', 'Olympics'],
  soccer_clubs: ['Lakers', 'Yankees', 'Dallas Cowboys'],
  rappers: ['Taylor Swift', 'Beethoven', 'Coldplay'],
  comedians: ['Isaac Newton', 'Napoleon', 'Messi'],
  movie_stars: ['Messi', 'Elon Musk', 'Napoleon'],
  film_directors: ['Messi', 'Mozart', 'Julius Caesar'],
  youtubers: ['Shakespeare', 'Napoleon', 'Beethoven'],
  songs: ['Taylor Swift', 'Coldplay', 'Spotify'],
  albums: ['Michael Jackson', 'Spotify', 'Coldplay'],
  movies_1980s: ['Titanic', 'Avatar', 'Frozen'],
  movies_2000s: ['Casablanca', 'Jaws', 'The Godfather'],
  movies_2010s: ['Titanic', 'Jaws', 'Shrek'],
  animated_movies: ['Schindler\'s List', 'Jaws', 'The Godfather'],
  horror_movies: ['Toy Story', 'Finding Nemo', 'Titanic'],
  anime: ['SpongeBob', 'Friends', 'Breaking Bad'],
  cartoons: ['Friends', 'Breaking Bad', 'Titanic'],
  superheroes: ['Thanos', 'Darth Vader', 'Harry Potter'],
  nintendo_games: ['Halo', 'Fortnite', 'God of War'],
  board_games: ['Minecraft', 'Fortnite', 'Basketball'],
  authors: ['Einstein', 'Picasso', 'Messi'],
  painters: ['Shakespeare', 'Mozart', 'Beethoven'],
  books: ['Star Wars', 'Titanic', 'Minecraft'],
  paintings: ['Harry Potter', 'Eiffel Tower', 'Statue of Liberty'],
  gods: ['Batman', 'Superman', 'Napoleon'],
  wars: ['Batman', 'Olympics', 'Titanic'],
  instruments: ['Spotify', 'Beethoven', 'Taylor Swift'],
  programming_languages: ['English', 'Windows', 'Linux'],
  birds: ['Lion', 'Bat', 'Butterfly', 'Pterodactyl'],
  mammals: ['Penguin', 'Shark', 'Crocodile', 'T rex'],
  horse_breeds: ['Zebra', 'Donkey', 'Unicorn'],
  rivers: ['Pacific Ocean', 'Mount Everest', 'Sahara'],
  mountains: ['Amazon', 'Nile', 'Pacific Ocean'],
  islands: ['Pacific Ocean', 'Amazon', 'Everest'],
  volcanoes: ['Everest', 'K2', 'Amazon'],
  us_cities: ['London', 'Paris', 'Toronto', 'Tokyo', 'Mexico City'],
  countries: ['Europe', 'Asia', 'Texas', 'California'],
  cheeses: ['Hamburger', 'Milk', 'Butter'],
  restaurant_chains: ['Walmart', 'Home Depot', 'Coca-Cola'],
  chemical_elements: ['Water', 'Steel', 'Bronze', 'Vibranium'],
  car_brands: ['Boeing', 'Nike', 'Apple'],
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

/** Famous names that once sat in a prompt's niche tail at rank 7; they must score like the famous names they are. */
const FAMOUS: Array<[CategoryId, string]> = [
  ['wrestlers', 'Rey Mysterio'], ['wrestlers', 'Seth Rollins'], ['tv_shows', 'Prison Break'],
  ['tv_shows', 'Teletubbies'], ['world_cities', 'Aarhus'], ['movies_1990s', 'Léon: The Professional'],
];

describe('famous names are not scored as niche', () => {
  for (const [id, name] of FAMOUS) {
    it(`${id}: ${name}`, async () => {
      const hit = AnswerMatcher.forCategory(await loadCategory(id)).match(name);
      expect(hit?.answer.name).toBe(name);
      expect(hit!.answer.rank).toBeLessThan(5);
    });
  }
});
