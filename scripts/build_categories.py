#!/usr/bin/env python3
"""Build Updraft's category files from public English Wikipedia data.

For each category this script:
  1. gathers candidate articles from the links on a few Wikipedia list pages
     (or from a fixed list of titles for closed sets),
  2. keeps the ones whose short description fits the prompt
     (e.g. "Breed of dog", "American basketball player"),
  3. scores each article by two public signals: its page views over the last
     60 days, and how many other language Wikipedias have an article on it
     (a steady measure of fame, so one news spike doesn't decide a rank),
  4. keeps the most viewed ones, sorts them and splits them into 7 rank bands
     (1 = most viewed / best known, 7 = least viewed / most niche),
  5. adds each article's redirects as aliases (nicknames, short forms and
     common misspellings), and
  6. writes src/data/categories/<id>.json for the game.

Standard library only; Python 3.12+. No API keys. Requests are spaced out and
follow Wikimedia's Retry-After answers. Run from the repo root:

    python3 scripts/build_categories.py                # every category
    python3 scripts/build_categories.py dog_breeds     # just one
"""

from __future__ import annotations

import bisect
import difflib
import hashlib
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

USER_AGENT = (
    "UpdraftCategoryBuilder/1.1 (https://github.com/Ethan21Dev/Updraft; "
    "word game data build, run by hand) python-urllib"
)
API_URL = "https://en.wikipedia.org/w/api.php"
PAGEVIEW_DAYS = 60
# How much each signal counts in the score (they're compared as percentiles).
VIEWS_WEIGHT = 0.6
MIN_INTERVAL_S = 1.0
# Answers are cached on disk so a re-run while tuning filters is fast.
# Set UPDRAFT_FRESH=1 to ignore the cache.
CACHE_DIR = Path(__file__).resolve().parent / ".build-cache"
OUT_DIR = Path(__file__).resolve().parent.parent / "src" / "data" / "categories"

# Share of the list in each band, best known first. Top bands are small so a
# rank 1 really means "everyone says this"; the niche end is wider.
BAND_SHARES = (0.06, 0.09, 0.12, 0.15, 0.18, 0.20, 0.20)

MAX_ALIASES = 15


@dataclass
class CategorySpec:
    id: str
    prompt: str
    # Wikipedia list pages whose links are the candidates.
    sources: list[str] = field(default_factory=list)
    # Or a fixed list of article titles (for closed sets).
    titles: list[str] = field(default_factory=list)
    # A candidate's short description must match `include` and not `exclude`.
    include: str = ""
    exclude: str = ""
    # Dropped when the description's head (before "in" or "of") matches this and
    # doesn't also say city or town: "Province of Nepal" goes, "City in
    # Mombasa County" stays.
    exclude_head: str = ""
    # Accept a candidate with no short description if its title matches this.
    blank_title: str = ""
    # Keep at most this many, the most viewed first.
    limit: int = 800
    # Closed sets (like Africa's countries) can't reach a few hundred answers.
    min_answers: int = 200
    # People: also accept a surname on its own when no other answer shares it.
    people: bool = False
    # Articles that pass the filters but don't answer the prompt.
    skip_titles: list[str] = field(default_factory=list)
    # Name "Cartagena, Colombia" just "Cartagena" (the full title stays an alias).
    comma_name: bool = False
    # Test `include` against the title too (e.g. "Ghost (1990 film)").
    match_title: bool = False
    # A pattern cut from each shown name (e.g. a " dog" suffix); the full title stays an alias.
    alias_drop: str = ""
    # Keep only redirects close to the name: for works, whose redirects often
    # name things inside them (a game's units, a show's characters).
    strict_aliases: bool = False
    # Drop sentence-case titles like "Loot box" or "Video game crash of 1983":
    # topics about the thing, where real titles are written in title case.
    skip_topics: bool = False
    # Extra aliases by answer name, for well-known short names redirects miss.
    extra_aliases: dict[str, list[str]] = field(default_factory=dict)
    # Also take every place outside the US that Wikidata lists with at least this
    # many people (0 = off), plus smaller places with many language articles.
    # Answers with no article of their own (they redirect to a list), added by
    # hand with a fixed rank and aliases.
    extra_answers: dict[str, tuple[int, list[str]]] = field(default_factory=dict)
    # Names that never count (sent to the game as "reject"), plus every country
    # name when `reject_countries` is set, unless the country is also an answer.
    reject: list[str] = field(default_factory=list)
    reject_countries: bool = False
    wikidata_min_population: int = 0
    wikidata_famous_links: int = 40
    wikidata_rank_at_most: int = 7000


# Big, long-running shows that "Name a TV show" adds by hand.
TV_SHOW_PAGES = [
    "Friends", "Seinfeld", "The Office (American TV series)", "Grey's Anatomy",
    "Stranger Things", "Game of Thrones", "Breaking Bad", "The Big Bang Theory",
    "Modern Family", "How I Met Your Mother", "Full House", "The Fresh Prince of Bel-Air",
    "Gilmore Girls", "Euphoria (American TV series)", "The Sopranos", "Glee (TV series)",
    "That '70s Show", "Two and a Half Men", "Parks and Recreation", "Brooklyn Nine-Nine",
    "Desperate Housewives", "Sex and the City", "Lost (2004 TV series)",
    "The Walking Dead (TV series)", "House (TV series)", "Scrubs (TV series)",
    "Hannah Montana", "iCarly", "Cheers", "Frasier",
    "Late Show with David Letterman", "The Oprah Winfrey Show", "The Tonight Show",
]

MUSIC_SOURCES = [
    "List of best-selling music artists",
    "List of artists who reached number one in the United States",
    "List of artists who reached number one on the UK singles chart",
]

DOGGY = (
    r"\bdogs?\b|hound|terrier|spaniel|retriever|sheepdog|mastiff|poodle|bulldog|spitz|pinscher|"
    r"schnauzer|\bsetter\b|\bpointer\b|collie|griffon|laika|husky|corgi|beagle|\bcur\b|shepherd"
)

# The 60 largest US cities, plus common short forms.
US_CITIES = [
    "New York", "New York City", "NYC", "Los Angeles", "LA", "Chicago", "Houston", "Phoenix", "Philadelphia",
    "Philly", "San Antonio", "San Diego", "Dallas", "Jacksonville", "Austin", "Fort Worth", "San Jose", "Columbus",
    "Charlotte", "Indianapolis", "San Francisco", "San Fran", "Seattle", "Denver", "Oklahoma City", "Nashville",
    "Washington", "Washington DC", "DC", "El Paso", "Las Vegas", "Vegas", "Boston", "Detroit", "Portland",
    "Louisville", "Memphis", "Baltimore", "Milwaukee", "Albuquerque", "Tucson", "Fresno", "Sacramento", "Mesa",
    "Kansas City", "Atlanta", "Omaha", "Colorado Springs", "Raleigh", "Long Beach", "Virginia Beach", "Miami",
    "Oakland", "Minneapolis", "Tulsa", "Bakersfield", "Wichita", "Arlington", "New Orleans", "Honolulu",
    "Anchorage", "Orlando", "Salt Lake City", "Pittsburgh", "Cleveland", "Cincinnati", "St. Louis", "Tampa",
    "Buffalo", "Hollywood", "Brooklyn", "Manhattan",
]

AFRICA = [
    "Algeria", "Angola", "Benin", "Botswana", "Burkina Faso", "Burundi", "Cape Verde",
    "Cameroon", "Central African Republic", "Chad", "Comoros",
    "Democratic Republic of the Congo", "Republic of the Congo", "Djibouti", "Egypt",
    "Equatorial Guinea", "Eritrea", "Eswatini", "Ethiopia", "Gabon", "The Gambia", "Ghana",
    "Guinea", "Guinea-Bissau", "Ivory Coast", "Kenya", "Lesotho", "Liberia", "Libya",
    "Madagascar", "Malawi", "Mali", "Mauritania", "Mauritius", "Morocco", "Mozambique",
    "Namibia", "Niger", "Nigeria", "Rwanda", "São Tomé and Príncipe", "Senegal",
    "Seychelles", "Sierra Leone", "Somalia", "South Africa", "South Sudan", "Sudan",
    "Tanzania", "Togo", "Tunisia", "Uganda", "Zambia", "Zimbabwe",
]

CATEGORIES: list[CategorySpec] = [
    CategorySpec(
        id="tv_stars",
        limit=1200,
        prompt="Name a TV star",
        sources=[
            "Primetime Emmy Award for Outstanding Lead Actor in a Drama Series",
            "Primetime Emmy Award for Outstanding Lead Actress in a Drama Series",
            "Primetime Emmy Award for Outstanding Lead Actor in a Comedy Series",
            "Primetime Emmy Award for Outstanding Lead Actress in a Comedy Series",
            "Primetime Emmy Award for Outstanding Supporting Actor in a Drama Series",
            "Primetime Emmy Award for Outstanding Supporting Actress in a Drama Series",
            "Primetime Emmy Award for Outstanding Supporting Actor in a Comedy Series",
            "Primetime Emmy Award for Outstanding Supporting Actress in a Comedy Series",
            "List of Saturday Night Live cast members",
            "Primetime Emmy Award for Outstanding Host for a Reality or Competition Program",
        ],
        # Hosts and TV personalities the Emmy acting lists miss.
        titles=[
            "Oprah Winfrey", "David Letterman", "Courteney Cox", "Jay Leno", "Conan O'Brien", "Jimmy Kimmel",
            "Stephen Colbert", "Jon Stewart", "Jerry Springer", "Judy Sheindlin", "Steve Harvey", "Ryan Seacrest",
            "Simon Cowell", "Kelly Ripa", "Regis Philbin", "Alex Trebek", "Pat Sajak", "Bob Barker",
            "Tyra Banks", "Martha Stewart", "Gordon Ramsay", "Guy Fieri", "Anthony Bourdain", "Bear Grylls",
            "Steve Irwin", "David Attenborough", "Fred Rogers", "Bob Ross", "Kim Kardashian", "Kris Jenner",
            "Ellen DeGeneres", "Dr. Phil", "Mariska Hargitay", "Ellen Pompeo", "Mark Harmon",
        ],
        include=r"\bact(or|ress)\b|comedian|presenter|television (host|personality)|talk show host|tv personality",
        exclude=r"^(film|television) (series|show)|\bseries\b|\bepisode\b|\bcharacter\b",
        people=True,
    ),
    CategorySpec(
        id="bands",
        prompt="Name a band",
        sources=MUSIC_SOURCES
        + [
            "List of Rock and Roll Hall of Fame inductees",
            "List of alternative rock artists",
            "List of heavy metal bands",
            "List of pop-punk bands",
            "List of girl groups",
            "List of grunge bands",
            "List of nu metal bands",
            "List of emo artists",
            "List of hard rock bands (A–M)",
            "List of hard rock bands (N–Z)",
            "List of new wave artists",
            "List of indie rock musicians",
            "List of punk rock bands, 0–K",
            "List of punk rock bands, L–Z",
            "List of post-grunge bands",
            "List of K-pop artists",
        ],
        include=r"\bband\b|\bgroup\b|\bduo\b|\btrio\b|\bquartet\b|\bensemble\b",
        exclude=r"\bsinger\b|\brapper\b|record label|\balbum\b|\bsong\b|company|media group|\bcharacter\b|genre|\btype of\b|whose members|consisting of|ethnic|comedy|\bwith (rock )?band\b|association|organi[sz]ation|\bfestival\b|\baward\b|\bchart\b",
        limit=1800,
    ),
    CategorySpec(
        id="nba_players",
        prompt="Name an NBA player",
        sources=[f"List of NBA players ({c})" for c in ["A", "B", "C", "D", "E–F", "G", "H", "I–J", "K", "L", "M", "N–O", "P–Q", "R", "S", "T–V", "W–Z"]],
        include=r"basketball",
        exclude=r"\bteam\b|\bseason\b|\barena\b|\bleague\b|referee|\bdraft\b|^basketball (coach|executive)",
        limit=2500,
        people=True,
        extra_aliases={
            "LeBron James": ["LeBron", "King James"],
            "Michael Jordan": ["MJ", "Jordan", "Air Jordan"],
            "Allen Iverson": ["AI", "The Answer"],
            "Damian Lillard": ["Dame", "Dame Time"],
            "Zion Williamson": ["Zion"],
            "Kobe Bryant": ["Kobe"],
            "Shaquille O'Neal": ["Shaq"],
            "Giannis Antetokounmpo": ["Giannis", "Greek Freak"],
            "Luka Dončić": ["Luka"],
            "Nikola Jokić": ["Joker"],
            "Victor Wembanyama": ["Wemby"],
            "Kevin Durant": ["KD"],
            "Shai Gilgeous-Alexander": ["SGA"],
            "Magic Johnson": ["Magic"],
            "Kareem Abdul-Jabbar": ["Kareem"],
            "Wilt Chamberlain": ["Wilt"],
            "Dirk Nowitzki": ["Dirk"],
            "Dwyane Wade": ["D-Wade"],
            "Anthony Davis": ["AD"],
        },
    ),
    CategorySpec(
        id="tv_shows",
        limit=2000,
        strict_aliases=True,
        prompt="Name a TV show",
        sources=[
            "Primetime Emmy Award for Outstanding Drama Series",
            "Primetime Emmy Award for Outstanding Comedy Series",
            "Primetime Emmy Award for Outstanding Animated Program",
            "Primetime Emmy Award for Outstanding Reality Competition Program",
            "Primetime Emmy Award for Outstanding Limited or Anthology Series",
            "Primetime Emmy Award for Outstanding Talk Series",
            "List of longest-running American television series",
            "List of longest-running British television programmes",
            "List of Netflix original programming",
            "List of HBO original programming",
            "List of programs broadcast by NBC",
            "List of programs broadcast by CBS",
            "List of programs broadcast by American Broadcasting Company",
            "List of programs broadcast by Fox",
            "List of programs broadcast by The CW",
            "List of programs broadcast by Nickelodeon",
            "List of programs broadcast by Disney Channel",
            "List of programs broadcast by Cartoon Network",
        ],
        skip_titles=["Miniseries", "Television show", "Sitcom", "Soap opera", "Reality television", "Talk show", "Game show"],
        # Big shows these lists can miss (cable, kids' and anime).
        titles=TV_SHOW_PAGES
        + [
            "Pretty Little Liars", "Community (TV series)", "Naruto (TV series)",
            "Dragon Ball Z", "Pokémon (TV series)", "Attack on Titan",
            "Bluey (2018 TV series)", "Peppa Pig", "Yellowstone (American TV series)",
            "The Walking Dead (TV series)", "Peaky Blinders (TV series)", "Money Heist",
            "The Boys (TV series)", "Squid Game",
        ],
        include=(
            r"\bseries\b|sitcom|\bshow\b|soap opera|\bdrama\b|competition|\bprogram(me)?\b|"
            r"miniseries|sketch comedy|\banime\b"
        ),
        exclude=(
            r"\bepisode\b|\bseason\b|\bcharacter\b|\bawards?\b|\bnetwork\b|\bchannel\b|\bfilm\b(?!.*series)|franchise|"
            r"\bhost\b|\bcontestant\b|\bpresenter\b|personality|\bact(or|ress)\b|\bgenre\b|designed for|"
            r"\bmanga\b|\bnovels?\b|\bbooks?\b|\bcomics?\b|video game|film series|\bpodcast\b|\bradio\b|"
            r"\bupcoming\b|\bmusical\b|\bplay\b|\bconcert\b|\btour\b|\bsong\b|\balbum\b|\bsport\b|\bleague\b|\bteam\b|"
            r"\bcompany\b|\bstudio\b|\bwriter\b|\bproducer\b|\bdirector\b|\bcreator\b|\bcomedian\b|\bsinger\b"
        ),
    ),
    CategorySpec(
        id="world_cities",
        prompt="Name a city outside the US",
        sources=[
            "List of cities with over 1 million inhabitants", "List of national capitals", "List of largest cities",
            "List of cities by international visitors", "List of European cities by population within city limits",
            "List of towns and cities with 100,000 or more inhabitants", "List of cities in Africa by population",
            "List of cities in China by population", "List of cities in India by population", "List of cities in Japan",
            "List of cities in Canada", "List of cities in Australia", "List of cities in the United Kingdom",
            "List of cities in Germany by population", "List of cities in Italy",
            "List of communes in France with over 20,000 inhabitants", "List of cities and towns in Russia by population",
            "List of Indonesian cities by population", "List of cities in Pakistan by population",
            "List of largest cities and towns in Turkey", "List of cities in South Korea", "List of cities in Vietnam",
            "Cities of the Philippines", "List of cities in Argentina by population", "List of cities in Mexico",
            "List of cities in Egypt", "List of cities in Ukraine", "List of cities in Sweden", "List of cities in Portugal",
            "Cities in New Zealand",
        ],
        comma_name=True,
        # Norway and Sweden title towns "Tromsø Municipality"; show "Tromsø".
        alias_drop=r"\s+Municipality$",
        skip_titles=[
            "Capital of Japan", "Şanlıurfa Province", "Capital of Wales", "City proper", "Grid plan", "Primate city", "Metropolis",
            "Ecumenopolis", "Satellite city", "Edge city", "Megacity", "Global city", "City-state",
        ],
        # Famous cities under a million people that aren't capitals.
        titles=[
            "Venice", "Florence", "Naples", "Manchester", "Liverpool", "Vancouver", "Cancún", "Geneva",
            "Zürich", "Frankfurt", "Perth", "Quebec City", "Hong Kong", "Singapore", "Delhi", "Nice",
            "Marseille", "Lyon", "Porto", "Seville", "Valencia", "Salzburg", "Kraków", "Bruges",
            "Rotterdam", "Antwerp", "Bordeaux", "Cannes", "Dubrovnik", "Cusco", "Cartagena, Colombia",
            "Hiroshima", "Agra", "Jaipur", "Casablanca", "Acapulco", "Halifax, Nova Scotia",
            "Victoria, British Columbia", "Edmonton", "Oxford", "Cambridge", "Bath, Somerset",
            "Macau", "Zermatt", "Hallstatt", "Positano", "Amalfi", "Banff, Alberta",
            "Luang Prabang", "Chefchaouen", "Taormina", "Sintra", "Bled", "Rothenburg ob der Tauber", "Giethoorn",
            "Portofino", "Mont-Saint-Michel", "Saint-Tropez", "Monaco", "Gstaad", "St. Moritz",
        ],
        include=r"\bcity\b|\bcapital\b|municipality|metropolis|\btown\b|megacity|\bcomm?une\b|\bsettlement\b|\bport\b",
        exclude=(
            r"united states|\bUS\b|U\.S\.|\bisland country\b|^country\b|^sovereign state|technology|"
            r"^metropolitan municipality|diocese|\bparish\b|\bconstituency\b|\buniversity\b|\bairport\b|"
            r"\bmaya site\b|archaeological"
        ),
        exclude_head=(
            r"\bprovince\b|\bdistrict\b|\bcounty\b|\bregion\b|neighbo|\bstate\b|territory|\bward\b|"
            r"\bcommunity\b|\bsuburb\b|\bquarter\b|\bborough\b|\bprefecture\b|\bgovernorate\b|\boblast\b"
        ),
        # Every place over 50,000 people (and smaller famous towns like Gramado
        # or Paraty) from Wikidata, so players can name a city from anywhere.
        wikidata_min_population=50_000,
        # Players reach for these first; a namesake abroad (Boston, England) or a
        # near-spelled city (Chicago, Chiclayo) mustn't turn them into a score.
        reject=US_CITIES + ["USA", "United States", "America", "England", "Scotland", "Wales", "Northern Ireland",
                            "UK", "Europe", "Asia", "Africa", "South America", "North America", "Oceania", "Antarctica"],
        reject_countries=True,
        limit=6000,
    ),
    CategorySpec(
        id="dog_breeds",
        limit=900,
        prompt="Name a dog breed",
        sources=["List of dog breeds", "List of dog crossbreeds", "List of extinct dog breeds", "List of dog breeds from India"],
        include=DOGGY + r"|\bbreed of\b|landrace",
        exclude=(
            r"\bperson\b|disease|kennel club|organi[sz]ation|\bfilm\b|\bbook\b|\bcharacter\b|\bwolf\b|"
            r"\bfox\b|\bgenus\b|\bspecies\b|\b(cat|horse|cattle|pig|chicken|goat|rabbit|sheep|pony)\b|"
            r"\bsport\b|\bshow\b|\bfood\b|\btrain(ing|ed)\b|\bstudy of\b|\bgroup of\b|\bcategory\b|"
            r"grooming|\bpark\b|\bcare\b|domestication|intelligence|disposition|\bprocess\b"
        ),
        blank_title=DOGGY,
        skip_titles=["Royal corgis", "Coydog", "Drafting (dog)", "Kennel Club of India", "Dog intelligence", "Dog breed", "Dog type", "Dog", "Mongrel", "Hairless dog", "Breed-specific legislation", "Dog licence",
            # Jobs and topics, not breeds or types.
            "Hunting dog", "Herding dog", "Sled dog", "Guard dog", "Toy dog", "Companion dog", "Gun dog", "Water dog",
            "Carriage dog", "Lap dog", "Police dog", "Detection dog", "Service dog", "Therapy dog", "Livestock guardian dog",
            "Free-ranging dog", "Dogs in warfare", "Soviet space dogs", "Aging in dogs", "Dogs in religion",
            "Body language of dogs", "Worldwide usage of police dogs", "Rare breed", "Working terrier", "Bulldog type",
            "African village dog", "Pointing dog", "School dog", "Cell dog", "Mercy dog", "Rez dog",
        ],
        # Popular crossbreeds the breed list leaves out.
        titles=["Labradoodle", "Goldendoodle", "Cockapoo", "Puggle", "Maltipoo"],
        # Designer crossbreeds that only have a line on the crossbreeds list.
        extra_answers={
            "Maltipoo": (4, ["Maltipoodle", "Moodle"]),
            "Bernedoodle": (4, ["Bernese Mountain Poo"]),
            "Sheepadoodle": (5, ["Sheepdoodle"]),
            "Aussiedoodle": (5, ["Aussiepoo"]),
            "Pomsky": (4, []),
            "Shih-poo": (5, ["Shihpoo", "Shoodle"]),
            "Yorkipoo": (5, ["Yorkiepoo"]),
            "Cavachon": (6, []),
            "Cavapoo": (5, ["Cavoodle"]),
            "Schnoodle": (6, []),
            "Chiweenie": (6, []),
            "Shorkie": (6, []),
            "Pomapoo": (6, ["Pomepoo"]),
            "Goldador": (6, []),
            "Chorkie": (7, []),
        },
        # Shown as "Pomeranian"; "Pomeranian dog" still counts.
        alias_drop=r"\s+dog$",
        extra_aliases={
            "Labrador Retriever": ["Labrador", "Lab"],
            "Pembroke Welsh Corgi": ["Corgi"],
            "American Cocker Spaniel": ["Cocker Spaniel"],
            "Pit bull": ["Pitbull"],
            "Dobermann": ["Doberman"],
            "Yorkshire Terrier": ["Yorkie"],
            "Shetland Sheepdog": ["Sheltie"],
            "German Shepherd": ["GSD", "Alsatian"],
            "Golden Retriever": ["Golden"],
            "Dachshund": ["Doxie", "Wiener dog", "Weiner dog", "Sausage dog", "Wiener"],
            "Australian Shepherd": ["Aussie"],
        },
    ),
    CategorySpec(
        id="movies_1990s",
        strict_aliases=True,
        prompt="Name a movie from the 1990s",
        sources=[f"List of American films of {y}" for y in range(1990, 2000)]
        + [f"List of British films of {y}" for y in range(1990, 2000)]
        + ["List of highest-grossing films"],
        include=r"\b199\d\b.*\bfilm\b|\bfilm\b.*\b199\d\b",
        exclude=r"\bseries\b|soundtrack|\balbum\b|\bsong\b|\bnovel\b|\bdirector\b|\bact(or|ress)\b|\bfestival\b|company|studio|distributor",
        match_title=True,
        limit=2000,
    ),
    CategorySpec(
        id="video_games",
        strict_aliases=True,
        skip_topics=True,
        prompt="Name a video game",
        sources=[
            "List of best-selling video games",
            "List of video games listed among the best",
            "List of best-selling PC games",
            "List of best-selling PlayStation 4 video games",
            "List of best-selling Nintendo Switch video games",
            "List of best-selling Nintendo DS video games",
            "List of best-selling Wii video games",
            "List of best-selling Xbox 360 video games",
            "List of best-selling PlayStation 2 video games",
            "List of best-selling Game Boy video games",
            "List of video games notable for negative reception",
            "List of Game of the Year awards",
            "List of best-selling video game franchises",
            "List of esports games",
            "List of best-selling PlayStation video games",
            "List of best-selling PlayStation 3 video games",
            "List of best-selling PlayStation 5 video games",
            "List of best-selling PlayStation Portable video games",
            "List of best-selling Xbox One video games",
            "List of best-selling Game Boy Advance video games",
            "List of best-selling Nintendo 3DS video games",
            "List of best-selling Nintendo 64 video games",
            "List of best-selling Super Nintendo Entertainment System video games",
            "List of best-selling Nintendo Entertainment System video games",
            "List of best-selling GameCube video games",
            "List of best-selling Wii U video games",
            "List of best-selling Sega Genesis video games",
            "List of best-selling mobile games",
            "List of most-played mobile games by player count",
        ],
        # Hugely played games the sales and "best of" lists miss.
        titles=[
            "Roblox", "Mortal Kombat", "Apex Legends", "Valorant", "Candy Crush Saga", "God of War (franchise)",
            "FIFA (video game series)", "NBA 2K", "Pokémon Go", "Clash of Clans", "Subway Surfers",
            "Fall Guys", "Genshin Impact", "Rainbow Six Siege", "PUBG: Battlegrounds", "Geometry Dash",
            "Five Nights at Freddy's", "Flappy Bird", "Temple Run", "Fruit Ninja", "Plants vs. Zombies",
            "Kirby (series)",
        ],
        include=r"video game|\bgame\b",
        skip_titles=[
            "Video game", "Esports", "Card game", "Board game", "Arcade game", "Mobile game", "Gameplay",
            "Expansion pack", "Sexual content in video games", "Sports video game", "Video game console",
            "Video game remake", "Strategy game", "Ed Boon", "Xbox", "Xbox (division)", "Xbox Live Arcade", "MobyGames", "Nintendo Classics", "Tencent Games",
            "Super Game Boy", "Golden age of arcade video games", "Sixth generation of video game consoles",
            "BigHit Series", "Pachinko", "Speedrunning", "Multicart", "GameStop", "Tamagotchi",
        ],
        extra_aliases={
            "Pokémon Red, Blue, and Yellow": ["Pokémon Red and Blue", "Pokémon Red", "Pokémon Blue"],
            "Kirby": ["Kirby games"],
        },
        match_title=True,
        exclude=(
            r"company|developer|publisher|console|creator|producer|\bengine\b|designer|\bplatform(?!(er|s)?\b ?(video )?games?\b)|studio|magazine|\bawards?\b|"
            r"\bcharacter\b|composer|\bfilm\b|\bpeople\b|(?<!-)\bperson\b|genre|journalist|critic|programmer|business model|aggregator|burial|"
            r"\bsequence\b|played over|\bindustry\b|website|\bterm\b|\bboard game\b|\bcard game\b|game show|\btelevision\b|"
            r"\btournament\b|\bleague\b|\bteam\b|\bconvention\b|\bexpo\b|\bservice\b|\bstore\b|\bcontrollers?\b|\bdatabase\b|\baccessor(y|ies)\b|\bgeneration of\b|\bbrand\b|"
            r"\bretailer\b|manufacturer|\bdivision\b|\bprogram\b|competition|championship|\bevent\b|exhibition|broadcaster|"
            r"emulator|cartridge|adapter|\bbook\b|organi[sz]ation|collective|(?<!in-)\bdevelopment\b|\btype of\b|\bclass of\b|"
            r"classification|\bprocess\b|^act of|recession|gambling|tabletop|playing cards|\bmode\b|packaging|subset|"
            r"\bitem\b|additional content|notable for"
        ),
        limit=2000,
    ),
    CategorySpec(
        id="singers",
        prompt="Name a singer",
        sources=MUSIC_SOURCES
        + [
            "Grammy Award for Best New Artist",
            "Grammy Award for Album of the Year",
            "Grammy Award for Record of the Year",
            "Grammy Award for Best Pop Solo Performance",
            "Grammy Award for Best Rap Album",
            "Grammy Award for Best Contemporary Country Album",
            "Grammy Award for Best R&B Album",
            "List of Rock and Roll Hall of Fame inductees",
            # Latin, K-pop, Afrobeats and streaming-era stars the US and UK lists miss.
            "List of best-selling Latin music artists",
            "Latin Grammy Award for Best New Artist",
            "Latin Grammy Award for Album of the Year",
            "Latin Grammy Award for Record of the Year",
            "List of most-streamed artists on Spotify",
            "Billboard Music Award for Top Latin Artist",
            "MTV Video Music Award for Best New Artist",
        ],
        titles=["Karol G", "Feid", "Peso Pluma", "Bad Bunny", "Rema (musician)", "Tyla (singer)", "Ado (singer)", "Kenshi Yonezu", "Lisa (rapper)", "Laufey (singer)", "Conan Gray", "Kali Uchis", "Bailey Zimmerman"],
        include=r"\bsinger\b|\brapper\b|\bvocalist\b|singer-songwriter|\bmusician\b",
        exclude=(
            r"\bband\b|\bgroup\b|\bduo\b|\btrio\b|"
            r"^(?!.*(singer|rapper|vocalist)).*\b(guitarist|drummer|bassist|pianist|keyboardist|violinist|"
            r"saxophonist|trumpeter|composer|conductor|DJ|producer|organist)\b"
        ),
        limit=2300,
        people=True,
    ),
    CategorySpec(
        id="dinosaurs",
        prompt="Name a dinosaur",
        sources=["List of dinosaur genera"],
        include=r"dinosaur|\bgenus\b|theropod|sauropod|ornithopod|ceratops|hadrosaur",
        exclude=(
            r"pterosaur|plesiosaur|ichthyosaur|mosasaur|crocodyl|synapsid|pelycosaur|pseudosuchian|therapsid|dinocephal|\blist\b|\bfilm\b|\bcharacter\b|\bfamily\b|"
            r"\bclade\b|\border\b|\bspecimen\b"
        ),
        limit=1500,
        extra_aliases={
            "Tyrannosaurus": ["T. rex", "Tyrannosaurus rex", "T-Rex"],
            "Velociraptor": ["Raptor"],
        },
    ),
    CategorySpec(
        id="africa_countries",
        prompt="Name a country in Africa",
        titles=AFRICA,
        min_answers=54,
        extra_aliases={
            "Democratic Republic of the Congo": ["DRC", "DR Congo", "Congo-Kinshasa"],
            "Republic of the Congo": ["Congo", "Congo-Brazzaville"],
            "Ivory Coast": ["Cote d'Ivoire"],
            "Eswatini": ["Swaziland"],
            "Cape Verde": ["Cabo Verde"],
        },
    ),
    CategorySpec(
        id="scientists",
        limit=2500,
        skip_topics=True,
        prompt="Name a famous scientist",
        sources=[
            "List of Nobel laureates in Physics",
            "List of Nobel laureates in Chemistry",
            "List of Nobel laureates in Physiology or Medicine",
            "List of physicists",
            "List of chemists",
            "List of biologists",
            "List of astronomers",
        ],
        include=(
            r"physicist|chemist|biologist|mathematician|scientist|astronomer|naturalist|geneticist|"
            r"botanist|zoologist|geologist|neuroscientist|physician|cosmologist|engineer|psycholog|"
            r"paleontolog|ecolog|immunolog|virolog|pharmacolog|inventor|polymath|meteorolog|"
            r"oceanograph|anthropolog|physiolog|biophysicist|crystallograph|bacteriolog|pathologist"
        ),
        exclude=(
            r"\bprize\b|\baward\b|\buniversity\b|\binstitute\b|\blaboratory\b|\bjournal\b|\bbook\b|\bfilm\b|"
            r"discipline|\bbranch\b|\bfield\b|\bstudy of\b|\bwho stud|\bprofession\b|\boccupation\b|\bscience of\b|"
            r"\blaws?\b|\bprinciple\b|\beffect\b|\bequation\b|\btheorem\b|\bwork by\b|\btreatise\b|"
            r"\breaction\b|\bmethod\b|\btechnique\b|^concept\b|\bhypothesis\b|rule of thumb|\bcompounds?\b|"
            r"\bsoftware\b|spectroscopy|\bengineering\b|^chemistry\b|^(type|group|area|class) of"
        ),
        # Household names the Nobel and subject lists miss.
        titles=[
            "Nikola Tesla", "Alan Turing", "Ada Lovelace", "Jane Goodall", "Bill Nye", "Pythagoras", "Euclid",
            "Hippocrates", "Ptolemy", "Carl Linnaeus", "Robert Hooke", "Edward Jenner", "Sigmund Freud",
            "Ivan Pavlov", "Robert Boyle", "Antoine Lavoisier", "Blaise Pascal", "Katherine Johnson",
            "Grace Hopper", "Tim Berners-Lee", "Alexander Graham Bell",
        ],
        people=True,
        extra_aliases={"Marie Curie": ["Curie", "Madame Curie"], "Galileo Galilei": ["Galileo"]},
    ),
]


# ---------------------------------------------------------------- HTTP

_last_request = 0.0


def _cache_path(kind: str, text: str) -> Path:
    return CACHE_DIR / kind / (hashlib.sha256(text.encode()).hexdigest()[:24] + ".json")


def _cache_get(path: Path) -> dict | None:
    if os.environ.get("UPDRAFT_FRESH") or not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _cache_put(path: Path, body: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(body), encoding="utf-8")


def api(params: dict[str, str], retries: int = 10) -> dict:
    """One Wikipedia API call, spaced out and retried on rate limits."""
    global _last_request
    query = {"action": "query", "format": "json", "formatversion": "2", "maxlag": "5", **params}
    data = urllib.parse.urlencode(query).encode()
    cache = _cache_path("api", data.decode())
    cached = _cache_get(cache)
    if cached is not None:
        return cached
    for attempt in range(retries):
        wait = MIN_INTERVAL_S - (time.monotonic() - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.monotonic()
        req = urllib.request.Request(
            API_URL,
            data=data,
            headers={"User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded"},
        )
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                body = json.load(resp)
        except urllib.error.HTTPError as exc:
            delay = int(exc.headers.get("Retry-After") or 5 * (attempt + 1))
            print(f"    HTTP {exc.code}; waiting {delay}s", file=sys.stderr)
            time.sleep(delay + 1)
            continue
        except (urllib.error.URLError, TimeoutError) as exc:
            print(f"    network error {exc}; retrying", file=sys.stderr)
            time.sleep(5 * (attempt + 1))
            continue
        if body.get("error", {}).get("code") == "maxlag":
            time.sleep(5)
            continue
        if "error" in body:
            raise RuntimeError(body["error"])
        _cache_put(cache, body)
        return body
    raise RuntimeError("Wikipedia API kept refusing requests")


def query_all(params: dict[str, str]) -> list[dict]:
    """Run a query through all its continuations and merge the pages by title."""
    pages: dict[str, dict] = {}
    cont: dict[str, str] = {}
    while True:
        body = api({**params, **cont})
        for page in body.get("query", {}).get("pages", []):
            merged = pages.setdefault(page["title"], {})
            for k, v in page.items():
                if isinstance(v, list):
                    merged.setdefault(k, []).extend(v)
                elif isinstance(v, dict):
                    merged.setdefault(k, {}).update(v)
                else:
                    merged[k] = v
        if "continue" not in body:
            return list(pages.values())
        cont = body["continue"]


SPARQL_URL = "https://query.wikidata.org/sparql"


def sparql(query: str, retries: int = 8) -> list[dict]:
    """One Wikidata query, cached like the API calls and retried when busy."""
    cache = _cache_path("sparql", query)
    cached = _cache_get(cache)
    if cached is not None:
        return cached["rows"]
    for attempt in range(retries):
        req = urllib.request.Request(
            SPARQL_URL,
            data=urllib.parse.urlencode({"query": query}).encode(),
            headers={"User-Agent": USER_AGENT, "Accept": "application/sparql-results+json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                rows = json.load(resp)["results"]["bindings"]
        except (urllib.error.URLError, TimeoutError) as exc:
            print(f"    Wikidata busy ({exc}); retrying", file=sys.stderr)
            time.sleep(10 * (attempt + 1))
            continue
        _cache_put(cache, {"rows": rows})
        return rows
    raise RuntimeError("Wikidata kept refusing the query")


def places_query(qid: str) -> str:
    """Places in one country with 10,000 people or more and an English article."""
    return (
        "SELECT ?item ?art (MAX(?pop) AS ?p) ?links WHERE {"
        f" ?item wdt:P17 wd:{qid} ; wdt:P1082 ?pop ; wikibase:sitelinks ?links . FILTER(?pop >= 10000)"
        " ?art schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ."
        " } GROUP BY ?item ?art ?links"
    )


# Wikidata sitelink counts for places, used in place of a slow langlinks call
# (a city's article can have hundreds of language links).
SITELINKS: dict[str, int] = {}


def country_names() -> list[str]:
    """English names of the world's countries, from Wikidata."""
    rows = sparql(
        "SELECT DISTINCT ?l WHERE { ?c wdt:P31 wd:Q3624078 . "
        "FILTER NOT EXISTS { ?c wdt:P31 wd:Q3024240 } ?c rdfs:label ?l . FILTER(lang(?l) = \"en\") }"
    )
    return sorted(b["l"]["value"] for b in rows)


def wikidata_places(min_population: int, famous_links: int) -> list[str]:
    """English article titles of places outside the US with at least
    `min_population` people, or 10,000 people and `famous_links` sitelinks."""
    countries = sparql(
        "SELECT DISTINCT ?c WHERE { ?c wdt:P31 wd:Q3624078 . "
        "FILTER NOT EXISTS { ?c wdt:P31 wd:Q3024240 } }"
    )
    qids = sorted(b["c"]["value"].rsplit("/", 1)[1] for b in countries)
    titles: dict[str, None] = {}
    for qid in qids:
        if qid == "Q30":  # the prompt is "outside the US"
            continue
        rows = sparql(places_query(qid))
        for b in rows:
            pop, links = float(b["p"]["value"]), int(b["links"]["value"])
            if pop >= min_population or links >= famous_links:
                art = urllib.parse.unquote(b["art"]["value"].rsplit("/wiki/", 1)[1]).replace("_", " ")
                titles[art] = None
                SITELINKS[art] = links
    print(f"    Wikidata: {len(titles)} places")
    return list(titles)


def candidates_from_sources(sources: list[str]) -> list[dict]:
    """Articles linked from the source pages, with short descriptions."""
    out: dict[str, dict] = {}
    for source in sources:
        pages = query_all(
            {
                "generator": "links",
                "titles": source,
                "gplnamespace": "0",
                "gpllimit": "max",
                "redirects": "1",
                "prop": "pageprops",
                "ppprop": "wikibase-shortdesc|disambiguation",
            }
        )
        found = [p for p in pages if not p.get("missing")]
        print(f"    {source}: {len(found)} links")
        if not found:
            raise RuntimeError(f"source page has no links (renamed or missing?): {source}")
        for p in found:
            out.setdefault(p["title"], p)
    return list(out.values())


def candidates_from_titles(titles: list[str], warn: bool = True) -> list[dict]:
    out: list[dict] = []
    for i in range(0, len(titles), 50):
        out.extend(
            query_all(
                {
                    "titles": "|".join(titles[i : i + 50]),
                    "redirects": "1",
                    "prop": "pageprops",
                    "ppprop": "wikibase-shortdesc|disambiguation",
                }
            )
        )
    missing = [p["title"] for p in out if p.get("missing")]
    if missing and warn:
        print(f"    WARNING: no article for {missing}", file=sys.stderr)
    return [p for p in out if not p.get("missing")]


_VIEWS_SEEN: dict[str, dict[str, int]] | None = None


def cached_views() -> dict[str, dict[str, int]]:
    """Daily views already in the cache, by title, whatever batch they came in.
    Page views take about ten calls per 50 titles, so a changed candidate list
    shouldn't mean fetching them all again."""
    global _VIEWS_SEEN
    if _VIEWS_SEEN is None:
        _VIEWS_SEEN = {}
        if not os.environ.get("UPDRAFT_FRESH"):
            for path in (CACHE_DIR / "api").glob("*.json"):
                body = json.loads(path.read_text(encoding="utf-8"))
                for page in body.get("query", {}).get("pages", []):
                    if isinstance(page.get("pageviews"), dict):
                        _VIEWS_SEEN.setdefault(page["title"], {}).update(page["pageviews"])
    return _VIEWS_SEEN


def fetch_pageviews(titles: list[str]) -> dict[str, int]:
    """Total views over the last PAGEVIEW_DAYS days for each title."""
    seen = cached_views()
    views = {
        t: sum(v for v in seen[t].values() if isinstance(v, int))
        for t in titles
        if t in seen and len(seen[t]) >= PAGEVIEW_DAYS - 1
    }
    titles = [t for t in titles if t not in views]
    for i in range(0, len(titles), 50):
        pages = query_all({"titles": "|".join(titles[i : i + 50]), "prop": "pageviews", "pvipdays": str(PAGEVIEW_DAYS)})
        views.update(views_from_pages(pages))
    return views


def fetch_language_counts(titles: list[str]) -> dict[str, int]:
    """How many other language Wikipedias have an article on each title."""
    counts: dict[str, int] = {t: SITELINKS[t] - 1 for t in titles if t in SITELINKS}
    titles = [t for t in titles if t not in counts]
    for i in range(0, len(titles), 50):
        pages = query_all({"titles": "|".join(titles[i : i + 50]), "prop": "langlinks", "lllimit": "max"})
        for p in pages:
            counts[p["title"]] = len(p.get("langlinks", []))
    return counts


def views_from_pages(pages: list[dict]) -> dict[str, int]:
    return {
        p["title"]: sum(v for v in (p.get("pageviews") or {}).values() if isinstance(v, int))
        for p in pages
    }


def fetch_redirects(titles: list[str]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for i in range(0, len(titles), 50):
        pages = query_all(
            {
                "titles": "|".join(titles[i : i + 50]),
                "prop": "redirects",
                "rdnamespace": "0",
                "rdlimit": "max",
                "rdprop": "title",
            }
        )
        for p in pages:
            out[p["title"]] = [r["title"] for r in p.get("redirects", [])]
    return out


# ---------------------------------------------------------------- shaping

ROMAN = {"ii": "2", "iii": "3", "iv": "4", "vi": "6", "vii": "7", "viii": "8", "ix": "9", "xi": "11", "xii": "12",
         "xiii": "13", "xiv": "14", "xv": "15", "xvi": "16"}
SHORT = {"st": "saint", "ste": "sainte", "mt": "mount", "ft": "fort", "dr": "doctor"}
FOLD = {"ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "đ": "d", "ł": "l"}


def key(text: str) -> str:
    """Same as the game's normalize(): used here to spot duplicates."""
    s = unicodedata.normalize("NFKD", text)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = "".join(FOLD.get(c.lower(), c) for c in s).lower()
    s = s.replace("&", " and ").replace("'", "").replace("’", "").replace("`", "")
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    s = re.sub(r"^the ", "", s)
    return "".join(SHORT.get(w, ROMAN.get(w, w)) for w in s.split(" "))


def clean_label(label: str) -> str:
    """Drop a trailing parenthetical like "Nirvana (band)" or "Up (2009 film)"."""
    return re.sub(r"\s*\([^)]*\)\s*$", "", label).strip()


def shortdesc(page: dict) -> str:
    return (page.get("pageprops") or {}).get("wikibase-shortdesc", "")


SMALL_WORDS = {"a", "an", "and", "as", "at", "by", "for", "in", "of", "on", "or", "the", "to", "vs.", "with"}


def is_topic_title(title: str) -> bool:
    """A sentence-case title ("Open world", "Hearthstone in esports"): a later
    word is a lowercase ordinary word and none is capitalised."""
    words = re.sub(r"\s*\(.*\)$", "", title).split()[1:]
    lower = [w for w in words if w[:1].isalpha() and w == w.lower() and w not in SMALL_WORDS]
    upper = [w for w in words if w != w.lower()]  # "Raman", "al-Haytham"
    return bool(lower) and not upper


def fits(page: dict, spec: CategorySpec) -> bool:
    """Does this candidate article answer the prompt?"""
    props = page.get("pageprops") or {}
    if "disambiguation" in props or page["title"].startswith(("List of", "Lists of")):
        return False
    if page["title"] in spec.skip_titles:
        return False
    if spec.skip_topics and is_topic_title(page["title"]):
        return False
    if not spec.include:
        return True
    desc = shortdesc(page)
    if not desc:
        return bool(spec.blank_title and re.search(spec.blank_title, page["title"], re.I))
    if not re.search(spec.include, f"{page['title']} — {desc}" if spec.match_title else desc, re.I):
        return False
    if spec.exclude and re.search(spec.exclude, desc, re.I):
        return False
    if spec.exclude_head:
        head = re.split(r"\b(?:in|of|on)\b|,", desc, maxsplit=1)[0]
        if re.search(spec.exclude_head, head, re.I) and not re.search(spec.include, head, re.I):
            return False
    return True


# Redirects that point at a part of an article (a tour, a list, a relative)
# rather than being another name for the thing itself.
JUNK_ALIAS = re.compile(
    r"^(lists?|bibliography|history|timeline|death|murder|assassination|personal life|career|outline|index|"
    r"culture|geography|economy|demographics|music|sport|transport|climate|politics) (of|in)\b|"
    r"discograph|filmograph|videograph|bibliograph|\btour\b|\bfamily\b|\baccolades\b|\bawards?\b|\bprize\b|"
    r"\bcharacters?\b|\bepisodes?\b|\bseason \d|\bseries \d|\bsoundtrack\b|\btheme song\b|\balbums?\b|\bsongs?\b|"
    r"\bnamed after\b|\bconcerts?\b|\bmerchandise\b|\bin popular culture\b|\bpeople from\b|\bcast\b",
    re.I,
)


def good_alias(alias: str, name: str) -> bool:
    k = key(alias)
    if len(k) < 2 or k == key(name):
        return False
    if len(alias) > 45 or ":" in alias or re.fullmatch(r"[\d\W_]+", alias):
        return False
    if JUNK_ALIAS.search(alias) and not JUNK_ALIAS.search(name):
        return False
    return True


def surname(name: str) -> str | None:
    parts = [p for p in re.split(r"\s+", name.strip()) if p]
    if len(parts) < 2:
        return None
    last = parts[-1]
    if last.rstrip(".").lower() in {"jr", "sr", "ii", "iii", "iv"} and len(parts) >= 3:
        last = parts[-2]
    last = last.strip(",.")
    return last if len(key(last)) >= 4 else None


def assign_ranks(count: int, shares: tuple[float, ...] = BAND_SHARES) -> list[int]:
    """Rank for each position in a list sorted best known first."""
    if count == 0:
        return []
    bounds: list[int] = []
    total = 0.0
    for share in shares:
        total += share
        bounds.append(round(total / sum(shares) * count))
    ranks: list[int] = []
    for i in range(count):
        for band, bound in enumerate(bounds, start=1):
            if i < bound:
                ranks.append(band)
                break
        else:
            ranks.append(len(shares))
    return ranks


@dataclass
class Row:
    name: str
    aliases: list[str]
    title: str
    score: float = 0.0


def percentiles(values: dict[str, float]) -> dict[str, float]:
    """Each title's share of the others it beats (ties share), from 0 to 1."""
    ordered = sorted(values.values())
    n = len(ordered)
    if n <= 1:
        return {t: 1.0 for t in values}
    out: dict[str, float] = {}
    for t, v in values.items():
        below = bisect.bisect_left(ordered, v)
        equal = bisect.bisect_right(ordered, v) - below
        out[t] = (below + (equal - 1) / 2) / (n - 1)
    return out


def fame_scores(titles: list[str], views: dict[str, int], languages: dict[str, int]) -> dict[str, float]:
    """Blend recent page views with how many languages cover the article."""
    v = percentiles({t: float(views.get(t, 0)) for t in titles})
    lang = percentiles({t: float(languages.get(t, 0)) for t in titles})
    return {t: VIEWS_WEIGHT * v[t] + (1 - VIEWS_WEIGHT) * lang[t] for t in titles}


def make_rows(
    titles_by_score: list[tuple[str, float]], limit: int, comma_name: bool = False, name_drop: str = ""
) -> list[Row]:
    """Best known first, one row per distinct name, at most `limit` rows."""
    rows: list[Row] = []
    seen: set[str] = set()
    for title, score in sorted(titles_by_score, key=lambda ts: (-ts[1], ts[0])):
        name = clean_label(title)
        if comma_name:
            name = name.split(", ")[0]
        if name_drop:
            short = re.sub(name_drop, "", name).strip()
            # "Samoyed dog" -> "Samoyed", but "Portuguese Water Dog" and "Taiwan Dog",
            # where "Dog" is part of the breed's name, keep their full names.
            if short and " " not in short:
                name = short
        k = key(name)
        if not k or k in seen:
            continue
        seen.add(k)
        rows.append(Row(name=name, aliases=[], title=title, score=score))
        if len(rows) >= limit:
            break
    return rows


def close_to_name(alias: str, name: str) -> bool:
    """Is this redirect plainly another way to write the name (a shared word,
    initials, or a near spelling), rather than something inside the work, like a
    game's character or a show's catchphrase?"""
    def words(text: str) -> list[str]:
        t = unicodedata.normalize("NFKD", text)
        t = "".join(c for c in t if not unicodedata.combining(c)).lower().replace("'", "").replace("’", "")
        # Split camel case too, so "SpongeBob" shares "bob" with "Spongebob".
        return re.findall(r"[a-z]+|\d+", re.sub(r"([a-z])([A-Z])", r"\1 \2", t)) or []

    a_words, n_words = words(alias), words(name)
    if any(len(w) >= 3 and w in n_words for w in a_words) or any(len(w) >= 3 and w in a_words for w in n_words):
        return True
    squashed, whole = key(alias), key(name)
    if len(squashed) >= 4 and (squashed in whole or whole in squashed):
        return True
    small = {"of", "the", "and", "a", "in", "on"}
    initials = "".join(w[0] for w in n_words)
    big = "".join(w[0] for w in n_words if w not in small)
    # Initials, allowing a trailing number or numeral ("GTA V", "SM64").
    letters = re.sub(r"\d+$|v$|iv$|iii$|ii$", "", squashed) or squashed
    if len(letters) >= 2 and (letters in initials or letters in big):
        return True
    return difflib.SequenceMatcher(None, squashed, whole).ratio() >= 0.75


def set_aliases(row: Row, candidates: list[str], preferred: list[str] | None = None, strict: bool = False) -> None:
    """Pick up to MAX_ALIASES aliases: hand-picked ones first, then the shortest redirects.
    With strict, a redirect counts only when it is close to the name."""
    seen = {key(row.name)}
    out: list[str] = []
    picked = list(preferred or [])
    for c in picked + sorted((clean_label(a) for a in candidates), key=len):
        if strict and c not in picked and not close_to_name(c, row.name):
            continue
        if good_alias(c, row.name) and key(c) not in seen:
            seen.add(key(c))
            out.append(c)
        if len(out) >= MAX_ALIASES:
            break
    row.aliases = out


def finish_aliases(rows: list[Row], people: bool) -> None:
    """Drop aliases that clash with another answer; add surnames for people.

    `rows` must be best known first. A surname goes to its only holder, or to
    a star (rank 1 or 2) whose namesakes are all at least two ranks more niche:
    "Curry" means Stephen Curry, not Seth.
    """
    name_keys = {key(r.name) for r in rows}
    alias_count: dict[str, int] = {}
    for r in rows:
        for a in r.aliases:
            alias_count[key(a)] = alias_count.get(key(a), 0) + 1
    for r in rows:
        r.aliases = [a for a in r.aliases if key(a) not in name_keys and alias_count[key(a)] == 1]
    if people:
        ranks = assign_ranks(len(rows))
        holders: dict[str, list[int]] = {}
        for i, r in enumerate(rows):
            s = surname(r.name)
            if s:
                holders.setdefault(key(s), []).append(i)
        taken = name_keys | set(alias_count)
        for k, idx in holders.items():
            if k in taken:
                continue
            top = idx[0]
            if len(idx) > 1 and not (ranks[top] <= 2 and ranks[idx[1]] >= ranks[top] + 2):
                continue
            s = surname(rows[top].name)
            if s not in rows[top].aliases:
                rows[top].aliases.append(s)


def restore_extra_aliases(rows: list[Row], extra: dict[str, list[str]]) -> None:
    """Hand-picked aliases win a clash: "Corgi" stays with the Pembroke."""
    names = {key(r.name) for r in rows}
    for r in rows:
        for a in reversed(extra.get(r.name, [])):
            k = key(a)
            if k in names or not good_alias(a, r.name):
                continue
            for other in rows:
                other.aliases = [x for x in other.aliases if key(x) != k]
            r.aliases.insert(0, a)


def to_category_json(spec: CategorySpec, rows: list[Row]) -> dict:
    rows = sorted(rows, key=lambda r: (-r.score, r.name))
    ranks = assign_ranks(len(rows))
    reject = list(spec.reject)
    if spec.reject_countries:
        answer_keys = {key(n) for r in rows for n in [r.name, *r.aliases]}
        reject += [c for c in country_names() if key(c) not in answer_keys]
    extra = {"reject": sorted(set(reject), key=str.lower)} if reject else {}
    return {
        "id": spec.id,
        "prompt": spec.prompt,
        "source": "English Wikipedia lists, page views (last 60 days) and language counts",
        "built": time.strftime("%Y-%m-%d"),
        "answers": sorted(
            [{"name": r.name, "aliases": r.aliases, "rank": rank} for r, rank in zip(rows, ranks)]
            + [
                {"name": name, "aliases": aliases, "rank": rank}
                for name, (rank, aliases) in spec.extra_answers.items()
                if key(name) not in {key(r.name) for r in rows}
            ],
            key=lambda a: a["rank"],
        ),
        **extra,
    }


def build(spec: CategorySpec) -> tuple[dict, list[dict]]:
    print(f"[{spec.id}] gathering candidates…")
    # Hand-picked titles skip the description filter; list links must pass it.
    picked = [p for p in candidates_from_titles(spec.titles) if "disambiguation" not in (p.get("pageprops") or {})]
    seen = {p["title"] for p in picked}
    pages = [p for p in candidates_from_sources(spec.sources) if p["title"] not in seen]
    listed = seen | {p["title"] for p in pages}
    if spec.wikidata_min_population:
        extra = [t for t in wikidata_places(spec.wikidata_min_population, spec.wikidata_famous_links) if t not in listed]
        pages += [p for p in candidates_from_titles(extra, warn=False) if p["title"] not in listed]
    kept = picked + [p for p in pages if fits(p, spec)]
    if spec.wikidata_min_population:
        # Page views cost ten calls per 50 places, so only the places with the
        # most language articles go on to be ranked.
        only_wd = {p["title"] for p in kept if p["title"] not in listed and p["title"] in SITELINKS}
        best = set(sorted(only_wd, key=lambda t: -SITELINKS[t])[: spec.wikidata_rank_at_most])
        kept = [p for p in kept if p["title"] not in only_wd or p["title"] in best]
    pages = picked + pages
    print(f"[{spec.id}] {len(kept)} of {len(pages)} fit; fetching page views…")
    titles = [p["title"] for p in kept]
    views = fetch_pageviews(titles)
    print(f"[{spec.id}] counting other-language articles…")
    languages = fetch_language_counts(titles)
    scores = fame_scores(titles, views, languages)
    rows = make_rows([(t, scores[t]) for t in titles], spec.limit, spec.comma_name, spec.alias_drop)
    print(f"[{spec.id}] keeping {len(rows)}; fetching redirects…")
    redirects = fetch_redirects([r.title for r in rows])
    for r in rows:
        preferred = list(spec.extra_aliases.get(r.name, []))
        if spec.alias_drop:
            preferred.append(re.sub(spec.alias_drop, "", r.name, flags=re.I).strip())
        if clean_label(r.title) != r.name:
            preferred.append(clean_label(r.title))
        set_aliases(r, redirects.get(r.title, []), preferred, spec.strict_aliases)
    finish_aliases(rows, spec.people)
    restore_extra_aliases(rows, spec.extra_aliases)
    data = to_category_json(spec, rows)
    if len(data["answers"]) < spec.min_answers:
        raise RuntimeError(f"only {len(data['answers'])} answers (need {spec.min_answers})")
    rejected = [{"title": p["title"], "desc": shortdesc(p)} for p in pages if p["title"] not in seen and not fits(p, spec)]
    return data, rejected


def main(argv: list[str]) -> int:
    wanted = set(argv)
    specs = [s for s in CATEGORIES if not wanted or s.id in wanted]
    if wanted - {s.id for s in specs}:
        print(f"unknown category: {', '.join(sorted(wanted - {s.id for s in specs}))}", file=sys.stderr)
        return 2
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    report_dir = Path(__file__).resolve().parent / ".build-report"
    report_dir.mkdir(exist_ok=True)
    failed: list[str] = []
    for spec in specs:
        try:
            data, rejected = build(spec)
        except Exception as exc:  # noqa: BLE001 - keep going, report at the end
            print(f"[{spec.id}] FAILED: {exc}", file=sys.stderr)
            failed.append(spec.id)
            continue
        path = OUT_DIR / f"{spec.id}.json"
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        (report_dir / f"{spec.id}.rejected.json").write_text(
            json.dumps(rejected, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        print(f"[{spec.id}] wrote {len(data['answers'])} answers")
    if failed:
        print(f"Failed: {', '.join(failed)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
