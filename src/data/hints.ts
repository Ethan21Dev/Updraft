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
  nfl_players: {
    clue: 'The only special teams player ever named Super Bowl MVP, for a 99-yard kickoff return in Super Bowl XXXI.',
    answer: 'Desmond Howard',
  },
  mlb_players: {
    clue: "The Tigers pitcher who lost a perfect game in 2010 when an umpire's blown call ruled the last out safe.",
    answer: 'Armando Galarraga',
  },
  nhl_players: {
    clue: 'The first Inuk player in the NHL, a hard-hitting winger for the Nashville Predators.',
    answer: 'Jordin Tootoo',
  },
  soccer_players: {
    clue: 'Colombian goalkeeper famous for his "scorpion kick" save against England at Wembley in 1995.',
    answer: 'René Higuita',
  },
  tennis_players: {
    clue: 'American who reached the 1978 US Open final at just 16, then won many doubles titles with Martina Navratilova.',
    answer: 'Pam Shriver',
  },
  boxers: {
    clue: '"The Ghost" from Youngstown, Ohio, who took the middleweight title from Jermain Taylor in 2007.',
    answer: 'Kelly Pavlik',
  },
  wrestlers: {
    clue: "Hulk Hogan's friend known as \"The Barber\", who gave beaten opponents a haircut.",
    answer: 'Brutus Beefcake',
  },
  f1_drivers: {
    clue: 'American who won the 1985 Indianapolis 500 after a famous "spin and win", two years after a season in Formula One.',
    answer: 'Danny Sullivan',
  },
  sports: {
    clue: 'A team sport played in a pool, where players carry a ball to a basket on the bottom.',
    answer: 'Underwater rugby',
  },
  soccer_clubs: {
    clue: 'English club nicknamed the Invincibles after going unbeaten through the first Football League season in 1888-89.',
    answer: 'Preston North End F.C.',
  },
  rappers: {
    clue: 'The rapper behind the 1989 dance-floor hit "Bust a Move".',
    answer: 'Young MC',
  },
  comedians: {
    clue: 'Comedian who played the kung fu fighting pimp Dolemite in 1970s films.',
    answer: 'Rudy Ray Moore',
  },
  movie_stars: {
    clue: 'He played Rudy, the Notre Dame walk-on, and Samwise Gamgee in The Lord of the Rings.',
    answer: 'Sean Astin',
  },
  film_directors: {
    clue: 'He made Plan 9 from Outer Space, often called the worst film ever made.',
    answer: 'Ed Wood',
  },
  youtubers: {
    clue: 'The engineer behind the channel Smarter Every Day, who films things in slow motion.',
    answer: 'Destin Sandlin',
  },
  songs: {
    clue: 'Bon Jovi rock anthem about Tommy and Gina, who are half way there.',
    answer: "Livin' on a Prayer",
  },
  albums: {
    clue: "Neutral Milk Hotel's 1998 album, partly inspired by The Diary of Anne Frank.",
    answer: 'In the Aeroplane Over the Sea',
  },
  movies_1980s: {
    clue: 'A 1989 comedy where Weird Al runs a small-town TV station.',
    answer: 'UHF',
  },
  movies_2000s: {
    clue: 'Bill Murray voiced a lazy, lasagna-loving orange cat in this 2004 film.',
    answer: 'Garfield: The Movie',
  },
  movies_2010s: {
    clue: 'Emma Stone plays a teen whose made-up rumor makes her life echo The Scarlet Letter.',
    answer: 'Easy A',
  },
  animated_movies: {
    clue: 'The first Peanuts feature film, from 1969, which builds up to a national spelling bee.',
    answer: 'A Boy Named Charlie Brown',
  },
  horror_movies: {
    clue: 'Stephen King story about a Nebraska town whose children worship He Who Walks Behind the Rows.',
    answer: 'Children of the Corn',
  },
  anime: {
    clue: 'Teen warriors in zodiac armor protect the goddess Athena in this 1980s series.',
    answer: 'Saint Seiya',
  },
  cartoons: {
    clue: 'Ms. Frizzle takes her class on field trips inside the human body and out to space.',
    answer: 'The Magic School Bus',
  },
  superheroes: {
    clue: "Jack Kirby's escape artist hero Scott Free, one of the New Gods.",
    answer: 'Mister Miracle',
  },
  nintendo_games: {
    clue: "A 1984 Nintendo arcade and console game where you flap through the air popping your rivals' balloons.",
    answer: 'Balloon Fight',
  },
  board_games: {
    clue: 'Battery-powered game where you pull funny bones out of Cavity Sam without touching the edges.',
    answer: 'Operation',
  },
  authors: {
    clue: 'Writer of the Goosebumps horror books for kids.',
    answer: 'R. L. Stine',
  },
  painters: {
    clue: 'Medieval Russian monk who painted the famous Trinity icon.',
    answer: 'Andrei Rublev',
  },
  books: {
    clue: 'Stanley Yelnats is sent to Camp Green Lake to dig in the dry lake bed.',
    answer: 'Holes',
  },
  paintings: {
    clue: 'Van Gogh painted himself with a dressing over one side of his head after he cut off part of his ear.',
    answer: 'Self-Portrait with Bandaged Ear',
  },
  gods: {
    clue: 'Greek god of satire and mockery, who found fault with everything the other gods made.',
    answer: 'Momus',
  },
  wars: {
    clue: 'A standoff over a pig shot on San Juan Island in 1859.',
    answer: 'Pig War',
  },
  instruments: {
    clue: 'A small keyboard that strikes metal rods instead of strings, the one Schroeder plays in Peanuts.',
    answer: 'Toy piano',
  },
  programming_languages: {
    clue: "Microsoft's beginner language that came free with MS-DOS, home of the banana-throwing game Gorillas.",
    answer: 'QBasic',
  },
  birds: {
    clue: 'A meadow songbird whose bubbly call sounds like its name, flying each year from North America to South America.',
    answer: 'Bobolink',
  },
  mammals: {
    clue: 'A raccoon relative from the Andes cloud forests, announced as a new species in 2013.',
    answer: 'Olinguito',
  },
  horse_breeds: {
    clue: 'A tiny Argentine breed, among the smallest horses in the world.',
    answer: 'Falabella',
  },
  rivers: {
    clue: 'Canadian river that runs north from near Lake Athabasca into Great Slave Lake.',
    answer: 'Slave River',
  },
  mountains: {
    clue: 'A peak on Kauai in Hawaii, often called one of the rainiest spots on Earth.',
    answer: 'Mount Waiʻaleʻale',
  },
  islands: {
    clue: "An Indonesian island home to the world's largest lizards.",
    answer: 'Komodo',
  },
  volcanoes: {
    clue: 'An active underwater volcano off Grenada in the Caribbean, with a playful name.',
    answer: "Kick 'em Jenny",
  },
  us_cities: {
    clue: "Illinois river town where Ulysses S. Grant worked in his family's leather store before the Civil War.",
    answer: 'Galena',
  },
  cheeses: {
    clue: 'A salty, crumbly Mexican cheese often sprinkled over grilled street corn.',
    answer: 'Cotija cheese',
  },
  restaurant_chains: {
    clue: 'Cincinnati chain that serves its chili over spaghetti under a pile of shredded cheddar.',
    answer: 'Skyline Chili',
  },
  chemical_elements: {
    clue: 'Element 43, the first element made artificially.',
    answer: 'Technetium',
  },
  car_brands: {
    clue: 'Italian supercar maker co-founded by disco producer Giorgio Moroder, known for its V16T.',
    answer: 'Cizeta',
  },
  countries: {
    clue: "A Himalayan kingdom that measures Gross National Happiness.",
    answer: 'Bhutan',
  },
};
