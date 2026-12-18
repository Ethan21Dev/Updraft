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
import http.client
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field, replace
from pathlib import Path

USER_AGENT = (
    "UpdraftCategoryBuilder/1.1 (https://github.com/Ethan21Dev/Updraft; "
    "word game data build, run by hand) python-urllib"
)
API_URL = "https://en.wikipedia.org/w/api.php"
PAGEVIEW_DAYS = 60
# How much each signal counts in the score (they're compared as percentiles).
VIEWS_WEIGHT = 0.6
MIN_INTERVAL_S = float(os.environ.get("UPDRAFT_INTERVAL", "1.0"))
# Answers are cached on disk so a re-run while tuning filters is fast.
# Set UPDRAFT_FRESH=1 to ignore the cache.
CACHE_DIR = Path(__file__).resolve().parent / ".build-cache"
OUT_DIR = Path(__file__).resolve().parent.parent / "src" / "data" / "categories"

# Share of the list in each band, best known first. Top bands are small so a
# rank 1 really means "everyone says this"; the niche end is wider.
BAND_SHARES = (0.06, 0.09, 0.12, 0.15, 0.18, 0.20, 0.20)

MAX_ALIASES = 15
# Famous names that only reached the deep tail (a list page missed them, or
# Wikidata files them oddly) would score rank 7 by mistake. Tail items with at
# least the ranked list's median language count, up to this many per prompt,
# are scored like the ranked list and take the rank they'd have there.
PROMOTE_AT_MOST = 300
# ... and only when its Wikipedia description names the same kind of thing as
# at least this share of the ranked list's descriptions, so a celebrity who
# once wrestled (Mike Tyson, "American boxer") stays where the tail put them.
PROMOTE_HEAD_SHARE = 0.03
# The deep tail keeps fewer, to keep each category's file small.
TAIL_ALIASES = 9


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
    # Or take the candidates from Wikidata: a SPARQL pattern that binds ?item
    # (e.g. "?item wdt:P106 wd:Q2252262 ." for rappers). Items need an English
    # article and at least `wd_min_links` sitelinks; the `wd_pool` with the most
    # sitelinks go on to be ranked by page views.
    wd_where: str = ""
    wd_min_links: int = 3
    wd_pool: int = 2500
    # Page views over this many days.
    pageview_days: int = 60
    # How fame is measured alongside language count: "views" (recent page
    # views) or "length" (the English article's length). Page views come back
    # a few titles per call, so the long Wikidata lists use article length,
    # which takes 50 titles a call: a well-known topic has a long article.
    fame: str = "views"
    # Wikidata lists are long, so only this share of answers, the best known,
    # get their Wikipedia redirects as aliases (the rest keep Wikidata's).
    redirect_share: float = 1.0
    # A pattern cut from a name to make a short alias: "Mount Everest" -> "Everest".
    short_form: str = ""
    # A deep tail: up to `deep_pool` more Wikidata items (from `deep_where`, or
    # `wd_where` when that's blank) with at least `deep_min_links` sitelinks,
    # added after the ranked list as rank 7. Niche answers players know count,
    # while the ranks of the main list stay as they were. Tail items need no
    # page views or article lengths, only Wikidata, so they're cheap. They pass
    # `include`/`exclude` (or `deep_include` when set) like any candidate.
    deep_where: str = ""
    deep_min_links: int = 2
    deep_pool: int = 0
    deep_include: str | None = None
    # Pages added to the deep tail by title, for items Wikidata files oddly
    # (a driver with no Formula 1 link, a YouTube channel rather than a person).
    deep_titles: list[str] = field(default_factory=list)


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
            # Breeds people call by their first word alone.
            "Catahoula Leopard Dog": ["Catahoula"],
            "Bergamasco Shepherd Dog": ["Bergamasco"],
            "Kangal Shepherd Dog": ["Kangal", "Anatolian Shepherd", "Anatolian"],
            "Romanian Mioritic Shepherd Dog": ["Mioritic"],
            "Bernese Mountain Dog": ["Bernese", "Berner"],
            "Rhodesian Ridgeback": ["Ridgeback"],
            "Cavalier King Charles Spaniel": ["Cavalier"],
            "Staffordshire Bull Terrier": ["Staffy", "Staffie"],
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


def decade(start: int) -> str:
    """Films first released in the ten years from `start` (an earlier premiere rules a film out)."""
    lo, hi = f'"{start}-01-01T00:00:00Z"^^xsd:dateTime', f'"{start + 10}-01-01T00:00:00Z"^^xsd:dateTime'
    return (
        f"VALUES ?fc {{ wd:Q11424 wd:Q24869 wd:Q29168811 wd:Q202866 wd:Q20650540 }} ?item wdt:P31 ?fc ; wdt:P577 ?d . FILTER(?d >= {lo} && ?d < {hi}) "
        f"FILTER NOT EXISTS {{ ?item wdt:P577 ?d2 FILTER(?d2 < {lo}) }}"
    )


def wd(id: str, prompt: str, where: str, **kw) -> CategorySpec:
    """A category built from Wikidata, ranked by article length and sitelinks."""
    kw.setdefault("fame", "length")
    kw.setdefault("redirect_share", 0.5)
    kw.setdefault("limit", 2000)
    return CategorySpec(id=id, prompt=prompt, wd_where=where, **kw)


# Famous cities elsewhere that share a name with a small US town: "Paris"
# shouldn't score as Paris, Texas.
WORLD_NAMESAKES = [
    "London", "Paris", "Rome", "Berlin", "Moscow", "Dublin", "Athens", "Toronto", "Vancouver", "Montreal",
    "Mexico City", "Madrid", "Lisbon", "Amsterdam", "Vienna", "Prague", "Warsaw", "Stockholm", "Oslo",
    "Copenhagen", "Tokyo", "Beijing", "Shanghai", "Sydney", "Melbourne", "Cairo", "Delhi", "Mumbai",
    "Manchester", "Liverpool", "Edinburgh", "Glasgow", "Belfast", "Florence", "Venice", "Naples", "Milan",
    "Barcelona", "Lima", "Havana", "Santiago", "Buenos Aires", "Rio de Janeiro", "Jerusalem", "Bethlehem",
    "Nazareth", "Moscow", "Odessa", "Troy", "Sparta", "Carthage", "Alexandria", "Lebanon", "Toledo",
    "Valencia", "Verona", "Geneva", "Hamburg", "Frankfurt", "Munich", "Hanover", "Birmingham", "York",
    "Cambridge", "Oxford", "Bristol", "Plymouth", "Halifax", "Victoria", "Kingston", "Belgrade", "Smyrna",
]

# Namesakes that are well-known US cities in their own right ("Birmingham" for
# a US city means Alabama), so they still count there.
US_NAMESAKES_KEPT = {
    "Birmingham", "Toledo", "Alexandria", "Cambridge", "Odessa", "Manchester", "Vancouver", "Naples", "Athens",
    "Bethlehem", "Troy", "Victoria", "Lebanon", "Syracuse", "Plymouth", "Kingston", "York", "Smyrna",
}

WD_CATEGORIES: list[CategorySpec] = [
    # Sports
    wd("nfl_players", "Name an NFL player",
       "?item wdt:P106 wd:Q19204627 ; wdt:P54 ?team . ?team wdt:P118 wd:Q1215884 .",
       wd_pool=4000, limit=2500, people=True,
       extra_aliases={"Tom Brady": ["TB12", "Brady"], "Patrick Mahomes": ["Mahomes"], "Jerry Rice": ["Rice"]}),
    wd("mlb_players", "Name an MLB player", "?item wdt:P1825 ?bref .",
       wd_pool=3500, limit=2500, people=True,
       extra_aliases={"Babe Ruth": ["Babe", "The Bambino"], "Shohei Ohtani": ["Ohtani", "Shohei"]}),
    wd("nhl_players", "Name an NHL player", "?item wdt:P106 wd:Q11774891 ; wdt:P118 wd:Q1215892 .",
       wd_pool=3500, limit=2500, people=True,
       extra_aliases={"Wayne Gretzky": ["The Great One", "Gretzky"], "Sidney Crosby": ["Sid the Kid"]}),
    wd("soccer_players", "Name a soccer player", "?item wdt:P106 wd:Q937857 .",
       wd_min_links=30, wd_pool=3000, limit=2500, people=True,
       extra_aliases={"Cristiano Ronaldo": ["CR7", "Ronaldo"], "Lionel Messi": ["Messi", "Leo Messi"],
                      "Ronaldo (Brazilian footballer)": ["R9"], "Pelé": ["Pele"], "Neymar": ["Neymar Jr"]}),
    wd("tennis_players", "Name a tennis player", "?item wdt:P106 wd:Q10833314 .",
       wd_min_links=8, wd_pool=2500, people=True),
    wd("boxers", "Name a boxer", "?item wdt:P106 wd:Q11338576 .", wd_min_links=6, wd_pool=2500, people=True,
       extra_aliases={"Muhammad Ali": ["Cassius Clay", "Ali"], "Mike Tyson": ["Iron Mike", "Tyson"]}),
    wd("wrestlers", "Name a pro wrestler", "?item wdt:P106 wd:Q13474373 .", wd_pool=3300, people=True,
       extra_aliases={"Dwayne Johnson": ["The Rock"], "Steve Austin": ["Stone Cold", "Stone Cold Steve Austin"]}),
    wd("f1_drivers", "Name a Formula 1 driver", "?item wdt:P106 wd:Q10841764 .", wd_pool=1200, min_answers=500,
       people=True, extra_aliases={"Lewis Hamilton": ["Hamilton"], "Max Verstappen": ["Verstappen", "Max"]}),
    wd("sports", "Name a sport", "{ ?item wdt:P31 wd:Q31629 } UNION { ?item wdt:P31 wd:Q349 }",
       wd_pool=1500, strict_aliases=True, redirect_share=1.0,
       extra_aliases={"Association football": ["Soccer", "Football"], "American football": ["Football"]}),
    wd("soccer_clubs", "Name a soccer club", "VALUES ?c { wd:Q476028 wd:Q103229495 } ?item wdt:P31 ?c .", wd_min_links=15, wd_pool=2500,
       extra_aliases={"FC Barcelona": ["Barcelona", "Barca"], "Manchester United F.C.": ["Man United", "Man Utd"],
                      "Real Madrid CF": ["Real Madrid"], "Manchester City F.C.": ["Man City"]},
       titles=['Chelsea F.C.', 'Arsenal F.C.', 'Tottenham Hotspur F.C.', 'Manchester City F.C.', 'Paris Saint-Germain FC', 'AC Milan', 'Inter Milan', 'Borussia Dortmund', 'Ajax (football club)', 'LA Galaxy', 'Inter Miami CF', 'Celtic F.C.', 'Rangers F.C.']),
    # Music and screen
    wd("rappers", "Name a rapper", "?item wdt:P106 wd:Q2252262 .", wd_pool=3500, people=True),
    wd("comedians", "Name a comedian", "VALUES ?job { wd:Q245068 wd:Q18545066 } ?item wdt:P106 ?job .", wd_pool=3500, people=True,
       include=r"comedian|comic|humou?rist|comedy|satirist"),
    wd("movie_stars", "Name a movie star", "VALUES ?job { wd:Q10800557 wd:Q33999 } ?item wdt:P106 ?job .", wd_min_links=40, wd_pool=3000,
       people=True, include=r"\b(actor|actress)\b"),
    wd("film_directors", "Name a film director", "?item wdt:P106 wd:Q2526255 .", wd_min_links=15, wd_pool=3000,
       people=True),
    wd("youtubers", "Name a YouTuber", "?item wdt:P106 wd:Q17125263 .", wd_pool=1600, min_answers=500,
       people=True, extra_aliases={"MrBeast": ["Mr Beast", "Jimmy Donaldson"], "PewDiePie": ["Pewds"]}),
    wd("songs", "Name a song", "VALUES ?c { wd:Q7366 wd:Q134556 } { ?item wdt:P31 ?c } UNION { ?item wdt:P31 wd:Q105543609 ; wdt:P7937 ?c }", wd_pool=4000,
       titles=["Despacito", "Old Town Road", "Uptown Funk", "Blinding Lights", "Happy (Pharrell Williams song)", "Macarena (Los del Río song)", "Baby Shark"],
       limit=2500, strict_aliases=True),
    wd("albums", "Name an album", "?item wdt:P31 wd:Q482994 .", wd_pool=3000, strict_aliases=True),
    wd("movies_1980s", "Name a movie from the 1980s", decade(1980), wd_pool=3000, strict_aliases=True),
    wd("movies_2000s", "Name a movie from the 2000s", decade(2000), wd_pool=3000, strict_aliases=True),
    wd("movies_2010s", "Name a movie from the 2010s", decade(2010), wd_pool=3000, strict_aliases=True),
    wd("animated_movies", "Name an animated movie",
       "{ VALUES ?c { wd:Q202866 wd:Q29168811 wd:Q20650540 } ?item wdt:P31 ?c } UNION { ?item wdt:P31 wd:Q11424 ; wdt:P136 wd:Q202866 }",
       wd_pool=2500, strict_aliases=True,
       # Animated films Wikidata files only as films.
       titles=["The Iron Giant", "The Mitchells vs. the Machines", "Who Framed Roger Rabbit", "Cool World"]),
    wd("horror_movies", "Name a horror movie", "?item wdt:P31 wd:Q11424 ; wdt:P136 wd:Q200092 .", wd_pool=3000,
       strict_aliases=True),
    wd("anime", "Name an anime", "VALUES ?c { wd:Q63952888 wd:Q1107 } ?item wdt:P31 ?c .", wd_pool=1500,
       min_answers=500, strict_aliases=True),
    wd("cartoons", "Name a cartoon", "?item wdt:P31 wd:Q117467246 .", wd_pool=2500, strict_aliases=True),
    wd("superheroes", "Name a superhero", "{ ?item wdt:P31 wd:Q188784 } UNION { ?item wdt:P106 wd:Q188784 }",
       wd_pool=800, min_answers=300, strict_aliases=True, redirect_share=1.0,
       titles=['Captain America', 'Deadpool', 'Hulk', 'Thor (Marvel Comics)', 'Ant-Man', 'Doctor Strange', 'Silver Surfer', 'Groot', 'Star-Lord', 'Nightwing', 'Supergirl', 'Catwoman', 'Human Torch', 'Mister Fantastic', 'Invisible Woman', 'Green Lantern', 'Hawkeye (Clint Barton)', 'Black Widow (Natasha Romanoff)', 'Captain Marvel (Carol Danvers)', 'Cyclops (Marvel Comics)', 'Venom (character)', 'Flash (DC Comics character)', 'Cyborg (DC Comics)', 'Beast Boy', 'Raven (DC Comics)', 'Starfire (DC Comics)', 'Ms. Marvel (Kamala Khan)', 'Moon Knight', 'Blade (character)', 'Punisher']),
    wd("nintendo_games", "Name a Nintendo game", "?item wdt:P31 wd:Q7889 ; wdt:P123 wd:Q8093 .", wd_pool=1000,
       min_answers=400, strict_aliases=True, redirect_share=1.0),
    wd("board_games", "Name a board game", "?item wdt:P31/wdt:P279? wd:Q131436 .", wd_pool=900, min_answers=300,
       strict_aliases=True, redirect_share=1.0,
       titles=['Scrabble', 'Monopoly (game)', 'Battleship (game)', 'Connect Four', 'Trivial Pursuit', 'Pictionary', 'Sorry! (game)', 'Trouble (board game)', 'Snakes and ladders', 'Backgammon', 'Mouse Trap (board game)', 'Guess Who?', 'Stratego', 'Ticket to Ride (board game)', 'Pandemic (board game)', 'Carcassonne (board game)', 'The Game of Life', 'Mancala', 'Go (game)']),
    # Arts and ideas
    wd("authors", "Name a famous author",
       "VALUES ?job { wd:Q6625963 wd:Q49757 wd:Q214917 } ?item wdt:P106 ?job .", wd_min_links=25, wd_pool=3000,
       people=True, include=r"\b(writer|novelist|poet|playwright|author|dramatist|essayist|storyteller|satirist)s?\b"),
    wd("painters", "Name a painter", "?item wdt:P106 wd:Q1028181 .", wd_min_links=15, wd_pool=3000, people=True,
       include=r"paint|artist|illustrator|printmaker|muralist|draughts|sculpt|engraver|watercolo"),
    wd("books", "Name a famous book", "?item wdt:P31 wd:Q7725634 .", wd_min_links=8, wd_pool=3000,
       strict_aliases=True, extra_aliases={"Nineteen Eighty-Four": ["1984"], "Harry Potter and the Philosopher's Stone": ["Harry Potter and the Sorcerer's Stone"]}),
    wd("paintings", "Name a famous painting", "?item wdt:P31 wd:Q3305213 .", wd_min_links=6, wd_pool=2000,
       strict_aliases=True,
       titles=['The Last Supper (Leonardo)', 'The Scream', 'Water Lilies (Monet series)', 'Sunflowers (Van Gogh series)', 'The Birth of Venus', 'American Gothic', 'Nighthawks (Hopper)', 'The Persistence of Memory', 'The Night Watch', 'The Kiss (Klimt)', "Whistler's Mother"]),
    wd("gods", "Name a god or goddess", "?item wdt:P31/wdt:P279* wd:Q178885 .", wd_pool=3000,
       extra_aliases={"Zeus": ["Jupiter"]}),
    wd("wars", "Name a war", "?item wdt:P31/wdt:P279? wd:Q198 .", wd_pool=1500, min_answers=500,
       # Wikidata files the Emu War as a military operation, a class too broad to take whole.
       titles=["Emu War"],
       extra_aliases={"World War II": ["WW2", "WWII", "Second World War"], "World War I": ["WW1", "WWI", "First World War", "Great War"]}),
    wd("instruments", "Name a musical instrument", "?item wdt:P279+ wd:Q34379 .", wd_pool=2200,
       include=r".", blank_title=r".",
       exclude=r"\b(software|effects?|technique|process|company|manufacturer|loudspeaker|sensor|seismometer|transducer|microphone|pickup|amplifier|toy)\b",
       skip_titles=["Loudspeaker", "Geophone", "Rattleback", "Throat microphone", "Neigh", "Octave effect", "P-90", "Soundbar",
                    "Adaptive hypermedia", "Gun salute", "Bass-baritone", "Klon Centaur", "Video synthesizer"],
       strict_aliases=True, redirect_share=1.0),
    wd("programming_languages", "Name a programming language", "?item wdt:P31/wdt:P279? wd:Q9143 .", wd_pool=900,
       titles=["C++", "Python (programming language)", "Swift (programming language)", "Kotlin (programming language)", "TypeScript", "Lua (programming language)", "Scratch (programming language)", "SQL", "C (programming language)"],
       min_answers=300, redirect_share=1.0, extra_aliases={"JavaScript": ["JS"], "C++": ["cpp", "C plus plus"]}),
    # Nature and places
    wd("birds", "Name a bird", "?item wdt:P171+ wd:Q5113 .", wd_min_links=20, wd_pool=3000, limit=2500,
       titles=['Penguin', 'Owl', 'Eagle', 'Hawk', 'Parrot', 'Hummingbird', 'Flamingo', 'Ostrich', 'Pelican', 'Crow', 'Duck', 'Goose', 'Swan', 'Pigeon', 'Turkey (bird)', 'Peafowl', 'Woodpecker', 'Robin', 'Cardinal (bird)', 'Toucan', 'Vulture', 'Kiwi (bird)']),
    wd("mammals", "Name a mammal", "?item wdt:P171+ wd:Q7377 .", wd_min_links=20, wd_pool=3000, limit=2500,
       titles=['Kangaroo', 'Elephant', 'Whale', 'Dolphin', 'Deer', 'Monkey', 'Rhinoceros', 'Squirrel', 'Rabbit', 'Mouse', 'Rat', 'Horse', 'Dog', 'Cat', 'Cattle', 'Pig', 'Sheep', 'Goat', 'Zebra', 'Hippopotamus', 'Koala', 'Sloth', 'Otter', 'Seal', 'Walrus', 'Bat', 'Hedgehog', 'Platypus', 'Raccoon', 'Skunk', 'Llama', 'Hyena', 'Gorilla', 'Chimpanzee']),
    wd("horse_breeds", "Name a horse breed", "?item wdt:P31 wd:Q1160573 .", wd_pool=500, min_answers=300,
       redirect_share=1.0, short_form=r"\s+(horse|pony)$"),
    wd("rivers", "Name a river", "?item wdt:P31 wd:Q4022 .", wd_min_links=10, wd_pool=2500,
       short_form=r"^River\s+|\s+River$", comma_name=True),
    wd("mountains", "Name a mountain", "?item wdt:P31 wd:Q8502 .", wd_min_links=10, wd_pool=2500,
       short_form=r"^(Mount|Mt\.?|Monte|Mont)\s+", comma_name=True),
    wd("islands", "Name an island", "VALUES ?c { wd:Q23442 wd:Q112099 } ?item wdt:P31 ?c .", wd_min_links=10, wd_pool=2500,
       short_form=r"\s+Islands?$|^Isle of\s+", comma_name=True,
       titles=['Sicily', 'Tasmania', 'Manhattan', 'Sardinia', 'Corsica', 'Hawaii (island)', 'Maui', 'Oahu', 'Puerto Rico', 'Iceland', 'Great Britain', 'Cuba', 'Jamaica', 'Sri Lanka', 'Taiwan', 'Java', 'Sumatra', 'Honshu', 'Hokkaido']),
    wd("volcanoes", "Name a volcano", "?item wdt:P31/wdt:P279* wd:Q8072 .", wd_pool=1300,
       short_form=r"^(Mount|Mt\.?)\s+|\s+Volcano$", comma_name=True,
       titles=['Krakatoa', 'Mount Vesuvius', 'Mount St. Helens', 'Mount Fuji', 'Eyjafjallajökull', 'Mount Pinatubo']),
    wd("us_cities", "Name a US city",
       "{ ?item wdt:P31 wd:Q1093829 } UNION { ?item wdt:P31/wdt:P279 wd:Q1093829 }",
       wd_pool=4000, limit=2500, comma_name=True, reject=[c for c in WORLD_NAMESAKES if c not in US_NAMESAKES_KEPT],
       extra_aliases={"New York City": ["NYC", "New York"], "Los Angeles": ["LA"], "Washington, D.C.": ["DC", "Washington DC"],
                      "Las Vegas": ["Vegas"], "Philadelphia": ["Philly"], "San Francisco": ["San Fran", "SF"]},
       titles=['Chicago', 'Los Angeles', 'Phoenix, Arizona', 'San Diego', 'San Antonio', 'Austin, Texas', 'Denver', 'Miami', 'Las Vegas', 'Nashville, Tennessee', 'Portland, Oregon', 'Honolulu', 'Anchorage, Alaska', 'Orlando, Florida', 'Memphis, Tennessee']),
    wd("countries", "Name a country", "?item wdt:P31 wd:Q3624078 . FILTER NOT EXISTS { ?item wdt:P31 wd:Q3024240 }",
       wd_pool=250, min_answers=180, redirect_share=1.0,
       extra_aliases={"United States": ["USA", "US", "America", "United States of America"],
                      "United Kingdom": ["UK", "Britain", "Great Britain"], "Democratic Republic of the Congo": ["DRC", "DR Congo"],
                      "Republic of the Congo": ["Congo"], "Ivory Coast": ["Cote d'Ivoire"], "Eswatini": ["Swaziland"],
                      "Czech Republic": ["Czechia"], "Myanmar": ["Burma"], "North Korea": ["DPRK"], "South Korea": ["Korea"],
                      "Netherlands": ["Holland"], "United Arab Emirates": ["UAE"], "Vatican City": ["Vatican"]}),
    # Food and things
    wd("cheeses", "Name a cheese", "{ ?item wdt:P279+ wd:Q10943 } UNION { ?item wdt:P31/wdt:P279* wd:Q10943 }",
       wd_pool=700, min_answers=300, redirect_share=1.0, short_form=r"\s+cheese$",
       titles=["Halloumi", "Labneh"], extra_aliases={"Monterey Jack": ["Pepper jack", "Jack cheese"]}),
    wd("restaurant_chains", "Name a restaurant chain", "VALUES ?c { wd:Q18509232 wd:Q18534542 wd:Q18654742 wd:Q76212517 } ?item wdt:P31 ?c .",
       wd_pool=800, min_answers=150, redirect_share=1.0,
       extra_aliases={"McDonald's": ["McDonalds", "Mickey D's"], "Kentucky Fried Chicken": ["KFC"]}),
    wd("chemical_elements", "Name a chemical element", "?item wdt:P31 wd:Q11344 ; wdt:P1086 ?z . FILTER(?z <= 118)",
       wd_min_links=1, wd_pool=200, min_answers=110, redirect_share=1.0),
    wd("car_brands", "Name a car brand", "?item wdt:P31 wd:Q786820 .", wd_pool=1700, redirect_share=1.0,
       short_form=r"\s+(Motor Company|Motor Corporation|Motors|Automobiles|Automobili|Automotive|Cars|Motor Co\.|AG|S\.p\.A\.|Group)$",
       extra_aliases={"Mercedes-Benz": ["Mercedes", "Benz"], "Volkswagen": ["VW"], "Chevrolet": ["Chevy"],
                      "Bayerische Motoren Werke": ["BMW"]},
       titles=['Mercedes-Benz', 'Tesla, Inc.', 'Rivian', 'Lucid Motors', 'Polestar']),
]

CATEGORIES += WD_CATEGORIES

# The deep tail of each prompt (see `deep_pool`): niche answers past the ranked
# list, so a player's obscure but right answer counts. A blank where reuses the
# category's own `wd_where`. Closed sets (countries, elements) need none.
_FILMS = "VALUES ?fc { wd:Q11424 wd:Q24869 wd:Q29168811 wd:Q202866 wd:Q20650540 } ?item wdt:P31 ?fc ; wdt:P577 ?d . "


def _decade(start: int) -> str:
    return _FILMS + f'FILTER(?d >= "{start}-01-01T00:00:00Z"^^xsd:dateTime && ?d < "{start + 10}-01-01T00:00:00Z"^^xsd:dateTime)'


NOT_VILLAIN = r"^(?!.*villain)"
US_STATE_NAMES = [
    "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia",
    "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland",
    "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
    "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania",
    "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington",
    "West Virginia", "Wisconsin", "Wyoming",
]
DEEP: dict[str, dict] = {
    # Prompts built from Wikipedia lists
    "tv_stars": dict(deep_where="VALUES ?job { wd:Q10798782 wd:Q947873 } ?item wdt:P106 ?job .", deep_min_links=10, deep_pool=9000),
    "bands": dict(deep_where="VALUES ?c { wd:Q215380 wd:Q5741069 wd:Q641066 wd:Q216337 wd:Q215048 } ?item wdt:P31 ?c .", deep_min_links=3, deep_pool=13000),
    "nba_players": dict(deep_where="?item wdt:P106 wd:Q3665646 ; wdt:P54 ?team . ?team wdt:P118 wd:Q155223 .", deep_pool=7000),
    "tv_shows": dict(deep_where="VALUES ?c { wd:Q5398426 wd:Q15416 wd:Q1259759 wd:Q526877 } ?item wdt:P31 ?c .", deep_min_links=3, deep_pool=13000),
    "world_cities": dict(
        deep_where="VALUES ?c { wd:Q515 wd:Q1549591 wd:Q5119 wd:Q3957 wd:Q200250 wd:Q1637706 } ?item wdt:P31 ?c . MINUS { ?item wdt:P17 wd:Q30 }",
        deep_min_links=8, deep_pool=10000),
    "dog_breeds": dict(deep_where="?item wdt:P31 wd:Q39367 .", deep_min_links=1, deep_pool=2000),
    # Small films that share a title with a famous one from another decade.
    "movies_1990s": dict(deep_where=_decade(1990), deep_min_links=3, deep_pool=11000, skip_titles=["Frozen"]),
    "video_games": dict(deep_where="?item wdt:P31 wd:Q7889 .", deep_min_links=5, deep_pool=13000),
    "singers": dict(deep_where="VALUES ?job { wd:Q177220 wd:Q488205 } ?item wdt:P106 ?job .", deep_min_links=8, deep_pool=13000),
    "dinosaurs": dict(deep_where="?item wdt:P171+ wd:Q430 ; wdt:P105 wd:Q34740 .", deep_pool=6000,
                      # Birds are dinosaurs too, but not what the prompt means.
                      deep_include=r"^(?!.*\b(birds?|avian|avialan)\b).*(dinosaur|reptile|theropod|sauropod|ornithopod|ceratops)"),
    "scientists": dict(
        deep_where="VALUES ?job { wd:Q901 wd:Q169470 wd:Q593644 wd:Q864503 wd:Q170790 wd:Q11063 wd:Q520549 wd:Q2374149 "
                   "wd:Q350979 wd:Q82594 } ?item wdt:P106 ?job .",
        deep_min_links=8, deep_pool=12000),
    # Prompts built from Wikidata
    # Pro Football Reference has every NFL player, even rookies with no team on Wikidata.
    "nfl_players": dict(deep_where="?item wdt:P3561 ?pfr .", deep_pool=11000),
    "mlb_players": dict(deep_pool=11000),
    # Newer players often have no league of their own, only their teams'.
    "nhl_players": dict(deep_where="?item wdt:P3522 ?nhl .", deep_pool=10000),
    "soccer_players": dict(deep_min_links=20, deep_pool=10000),
    "tennis_players": dict(deep_min_links=3, deep_pool=8000),
    "boxers": dict(deep_min_links=3, deep_pool=8000),
    # Cagematch lists nearly every wrestler; Wikidata misfiles some jobs.
    "wrestlers": dict(deep_where="{ ?item wdt:P106 wd:Q13474373 } UNION { ?item wdt:P2728 ?cm . ?item wdt:P31 wd:Q5 }", deep_pool=8000),
    "f1_drivers": dict(deep_min_links=1, deep_pool=3000, deep_titles=["Nyck de Vries"]),
    "sports": dict(deep_where="VALUES ?c { wd:Q349 wd:Q31629 wd:Q2312410 wd:Q43767805 wd:Q216048 } ?item wdt:P31 ?c .",
                   deep_min_links=1, deep_pool=4000),
    "soccer_clubs": dict(
        deep_where="{ VALUES ?c { wd:Q476028 wd:Q103229495 } ?item wdt:P31 ?c } UNION { ?item wdt:P31 wd:Q847017 ; wdt:P641 wd:Q2736 }",
        deep_min_links=4, deep_pool=9000),
    "rappers": dict(deep_pool=10000),
    # Every tail item already has comedian as a job; many are described only as actors.
    "comedians": dict(deep_pool=9000, deep_include=""),
    "movie_stars": dict(deep_where="?item wdt:P106 wd:Q33999 .", deep_min_links=20, deep_pool=12000),
    "film_directors": dict(deep_min_links=5, deep_pool=10000),
    "youtubers": dict(deep_min_links=1, deep_pool=4000,
                      deep_titles=["Dude Perfect", "Sidemen", "Smosh", "Rhett & Link", "Yes Theory", "Try Guys", "Unus Annus"]),
    "songs": dict(deep_min_links=3, deep_pool=14000),
    "albums": dict(deep_min_links=3, deep_pool=11000),
    "movies_1980s": dict(deep_where=_decade(1980), deep_min_links=3, deep_pool=11000),
    "movies_2000s": dict(deep_where=_decade(2000), deep_min_links=3, deep_pool=11000),
    "movies_2010s": dict(deep_where=_decade(2010), deep_min_links=3, deep_pool=11000),
    "animated_movies": dict(deep_pool=8000),
    "horror_movies": dict(deep_pool=8000),
    "anime": dict(deep_where="VALUES ?c { wd:Q63952888 wd:Q1107 wd:Q21198342 wd:Q20650540 wd:Q220898 wd:Q113687694 } ?item wdt:P31 ?c .",
                  deep_pool=8000),
    "cartoons": dict(deep_where="VALUES ?c { wd:Q117467246 wd:Q581714 } ?item wdt:P31 ?c .", deep_pool=6000),
    # Heroes, and members of a superhero team (Wikidata files many heroes, like
    # Squirrel Girl, only as comics characters, alongside the villains).
    "superheroes": dict(
        deep_where="{ ?item wdt:P31 wd:Q188784 } UNION { ?item wdt:P106 wd:Q188784 } "
                   "UNION { ?item wdt:P463 ?team . ?team wdt:P31 wd:Q15720567 }",
        deep_min_links=2, deep_pool=3000, deep_include=NOT_VILLAIN,
        # Villains and supporting cast who once joined a hero team.
        skip_titles=["Doctor Doom", "Poison Ivy", "Doctor Octopus", "Sabretooth", "Amanda Waller", "Mercy Graves",
                     "Andreas von Strucker", "Henry Peter Gyrich", "Veranke", "Lady Shiva", "Cheshire", "Floronic Man",
                     "Madelyne Pryor", "Brainiac 8", "Silver Samurai", "Maria Hill", "Steve Trevor", "Moira MacTaggert",
                     "Dum Dum Dugan", "Flash Thompson", "Larry Lance", "Snapper Carr", "Felicity Smoak", "Sue Dibny",
                     "Kenuichio Harada", "Inza Cramer", "Thomas Kalmaku", "Abigail Brand", "Drusilla", "Madison Jeffries"]),
    "nintendo_games": dict(
        deep_where="VALUES ?c { wd:Q7889 wd:Q7058673 } ?item wdt:P31 ?c . { ?item wdt:P123 wd:Q8093 } UNION { ?item wdt:P178 wd:Q8093 }",
        deep_min_links=1, deep_pool=3000),
    "board_games": dict(deep_where="VALUES ?c { wd:Q131436 wd:Q3244175 wd:Q1150710 } ?item wdt:P31 ?c .", deep_min_links=1, deep_pool=4000,
                        deep_include=r"^(?!.*(role-playing|video game|card game|collectible))"),
    # Children's and YA writers are often filed only as writers.
    "authors": dict(deep_where="VALUES ?job { wd:Q6625963 wd:Q49757 wd:Q214917 wd:Q4853732 wd:Q18844224 } ?item wdt:P106 ?job .",
                    deep_min_links=6, deep_pool=10000, deep_titles=["Jeff Kinney", "Jason Reynolds", "Dav Pilkey", "Rick Riordan"]),
    "painters": dict(deep_min_links=5, deep_pool=8000),
    "books": dict(deep_where="VALUES ?c { wd:Q7725634 wd:Q8261 wd:Q571 } ?item wdt:P31 ?c .", deep_min_links=3, deep_pool=11000, deep_titles=["Hatchet (novel)"],
                  skip_titles=["Minecraft"]),
    "paintings": dict(deep_min_links=2, deep_pool=5000, deep_titles=["The Great Wave off Kanagawa", "Fine Wind, Clear Morning"]),
    "gods": dict(deep_min_links=2, deep_pool=6000),
    "wars": dict(deep_min_links=1, deep_pool=4000),
    "instruments": dict(deep_min_links=2, deep_pool=4000),
    "programming_languages": dict(deep_min_links=1, deep_pool=3000),
    "birds": dict(deep_min_links=6, deep_pool=8000),
    "mammals": dict(deep_min_links=6, deep_pool=8000),
    "horse_breeds": dict(deep_min_links=1, deep_pool=2000),
    # Wikidata files some big rivers (the Zambezi) as a "main stem" or border river.
    "rivers": dict(deep_where="VALUES ?c { wd:Q4022 wd:Q47521 wd:Q573344 wd:Q4366834 wd:Q108822533 wd:Q3073652 wd:Q16465938 "
                              "wd:Q12099220 wd:Q1074069 } ?item wdt:P31 ?c .", deep_min_links=5, deep_pool=10000),
    "mountains": dict(deep_min_links=4, deep_pool=10000),
    "islands": dict(deep_where="VALUES ?c { wd:Q23442 wd:Q112099 wd:Q33837 wd:Q1402592 } ?item wdt:P31 ?c .",
                    deep_min_links=4, deep_pool=9000),
    "volcanoes": dict(deep_min_links=1, deep_pool=4000),
    # Small towns named after a state ("Oregon, Ohio") would let a state pass as a city.
    "us_cities": dict(deep_min_links=2, deep_pool=11000, skip_titles=US_STATE_NAMES),
    "cheeses": dict(deep_min_links=1, deep_pool=3000),
    "restaurant_chains": dict(
        deep_where="{ VALUES ?c { wd:Q18509232 wd:Q18534542 wd:Q18654742 wd:Q76212517 } ?item wdt:P31 ?c } "
                   "UNION { VALUES ?ind { wd:Q1196486 wd:Q11707 } ?item wdt:P452 ?ind }",
        deep_min_links=1, deep_pool=4000),
    "car_brands": dict(
        deep_where="{ VALUES ?c { wd:Q786820 wd:Q10429667 } ?item wdt:P31 ?c } UNION { ?item wdt:P31 wd:Q431289 ; wdt:P1056 wd:Q1420 } "
                   "UNION { ?item wdt:P31 wd:Q431289 ; wdt:P452 wd:Q190117 }",
        deep_min_links=1, deep_pool=4000),
}
CATEGORIES = [replace(c, **DEEP.get(c.id, {})) for c in CATEGORIES]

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
                # Wikidata labels can hold raw control characters.
                rows = json.loads(resp.read().decode("utf-8"), strict=False)["results"]["bindings"]
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.IncompleteRead, ValueError) as exc:
            # ValueError: a reply cut off mid-JSON.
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


# English aliases and labels from Wikidata, by article title.
WD_ALIASES: dict[str, list[str]] = {}


def split_values(where: str) -> list[str]:
    """A pattern that opens with "VALUES ?x { a b c }", as one pattern per value."""
    m = re.match(r"\s*VALUES (\?\w+) \{([^}]*)\}(.*)$", where, re.S)
    values = m.group(2).split() if m else []
    if len(values) < 2:
        return [where]
    return [f"VALUES {m.group(1)} {{ {v} }}{m.group(3)}" for v in values]


def wikidata_items(spec: CategorySpec) -> list[dict]:
    """Candidate pages for a Wikidata-backed category, most sitelinks first,
    with Wikidata's English description standing in for the short description."""
    def top(where: str) -> str:
        return (
            "SELECT DISTINCT ?item ?art ?links WHERE { "
            f"{where} ?item wikibase:sitelinks ?links . FILTER(?links >= {spec.wd_min_links}) "
            "?art schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . "
            f"}} ORDER BY DESC(?links) LIMIT {spec.wd_pool}"
        )

    whole = top(spec.wd_where)
    parts = split_values(spec.wd_where)
    if len(parts) == 1 or _cache_get(_cache_path("sparql", whole)) is not None:
        rows = sparql(whole)
    else:
        # One query per class or job: a big VALUES list can time out as a whole.
        rows = [b for part in parts for b in sparql(top(part))]
    found: dict[str, tuple[str, int]] = {}
    for b in rows:
        qid = b["item"]["value"].rsplit("/", 1)[1]
        title = urllib.parse.unquote(b["art"]["value"].rsplit("/wiki/", 1)[1]).replace("_", " ")
        found.setdefault(qid, (title, int(b["links"]["value"])))
    best = sorted(found.items(), key=lambda kv: -kv[1][1])[: spec.wd_pool]
    items = dict(best)
    info: dict[str, tuple[str, list[str]]] = {}
    qids = sorted(items)
    for i in range(0, len(qids), 200):
        batch = " ".join(f"wd:{q}" for q in qids[i : i + 200])
        for b in sparql(
            "SELECT ?item ?label ?desc (GROUP_CONCAT(DISTINCT ?alt; separator=\"|||\") AS ?alts) WHERE { "
            f"VALUES ?item {{ {batch} }} "
            "OPTIONAL { ?item rdfs:label ?label FILTER(lang(?label) = \"en\") } "
            "OPTIONAL { ?item schema:description ?desc FILTER(lang(?desc) = \"en\") } "
            "OPTIONAL { ?item skos:altLabel ?alt FILTER(lang(?alt) = \"en\") } "
            "} GROUP BY ?item ?label ?desc"
        ):
            qid = b["item"]["value"].rsplit("/", 1)[1]
            alts = [a for a in b.get("alts", {}).get("value", "").split("|||") if a]
            if "label" in b:
                alts.insert(0, b["label"]["value"])
            info[qid] = (b.get("desc", {}).get("value", ""), alts)
    pages = []
    for qid, (title, links) in items.items():
        desc, alts = info.get(qid, ("", []))
        SITELINKS[title] = links
        WD_ALIASES[title] = alts
        pages.append({"title": title, "pageprops": {"wikibase-shortdesc": desc} if desc else {}})
    print(f"    Wikidata: {len(pages)} items")
    return pages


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


def recent_total(days_views: dict[str, int | None], days: int) -> int:
    """Views over the latest `days` days of a title's daily counts."""
    latest = sorted(days_views)[-days:]
    return sum(v for d in latest if isinstance(v := days_views[d], int))


def fetch_pageviews(titles: list[str], days: int = PAGEVIEW_DAYS) -> dict[str, int]:
    """Total views over the last `days` days for each title."""
    seen = cached_views()
    views = {t: recent_total(seen[t], days) for t in titles if t in seen and len(seen[t]) >= days - 1}
    titles = [t for t in titles if t not in views]
    for i in range(0, len(titles), 50):
        pages = query_all({"titles": "|".join(titles[i : i + 50]), "prop": "pageviews", "pvipdays": str(days)})
        for p in pages:
            if isinstance(p.get("pageviews"), dict):
                views[p["title"]] = recent_total(p["pageviews"], days)
            else:
                views[p["title"]] = 0
        print(f"    page views: {min(i + 50, len(titles))}/{len(titles)}", end="\r", flush=True)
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


def fetch_lengths(titles: list[str]) -> dict[str, int]:
    """Length in bytes of each English article."""
    out: dict[str, int] = {}
    for i in range(0, len(titles), 50):
        for p in query_all({"titles": "|".join(titles[i : i + 50]), "prop": "info"}):
            out[p["title"]] = int(p.get("length") or 0)
    return out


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
    s = s.replace("&", " and ").replace("+", " plus ").replace("#", " sharp ").replace("'", "").replace("’", "").replace("`", "")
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


# Crude redirects (mocking nicknames) never become accepted answers.
CRUDE = re.compile(r"\b(cocks?|fuck\w*|shit\w*|dicks?|pussy|cunt|bitch\w*|whore|slut|retard\w*|nigg\w*|fags?|faggot|rape|penis|porn\w*|ass)\b", re.I)


def good_alias(alias: str, name: str) -> bool:
    if CRUDE.search(alias) and not CRUDE.search(name):
        return False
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
            # Hand-picked, so no alias filter beyond a clash: "1984" may stand alone.
            if k in names or len(k) < 2 or k == key(r.name):
                continue
            for other in rows:
                other.aliases = [x for x in other.aliases if key(x) != k]
            r.aliases.insert(0, a)


def to_category_json(
    spec: CategorySpec, rows: list[Row], tail: list[Row] | None = None, promoted: list[tuple[Row, int]] | None = None
) -> dict:
    rows = sorted(rows, key=lambda r: (-r.score, r.name))
    tail = tail or []
    promoted = promoted or []
    moved = {r.title for r, _ in promoted}
    tail = [r for r in tail if r.title not in moved]
    ranks = assign_ranks(len(rows))
    reject = list(spec.reject)
    if spec.reject_countries:
        answer_keys = {key(n) for r in rows + tail for n in [r.name, *r.aliases]}
        reject += [c for c in country_names() if key(c) not in answer_keys]
    extra: dict = {"reject": sorted(set(reject), key=str.lower)} if reject else {}
    main = sorted(
        [{"name": r.name, "aliases": r.aliases, "rank": rank} for r, rank in zip(rows, ranks)]
        + [
            {"name": name, "aliases": aliases, "rank": rank}
            for name, (rank, aliases) in spec.extra_answers.items()
            if key(name) not in {key(r.name) for r in rows}
        ]
        + [{"name": r.name, "aliases": r.aliases, "rank": rank} for r, rank in promoted],
        key=lambda a: a["rank"],
    )
    main_keys = {key(a["name"]) for a in main}
    deep = [{"name": r.name, "aliases": r.aliases, "rank": 7} for r in tail if key(r.name) not in main_keys]
    if deep:
        # Answers from this index on are the deep tail: the game allows them
        # one typo fewer, so a misspelled famous name can't land on one.
        extra["deep"] = len(main)
    return {
        "id": spec.id,
        "prompt": spec.prompt,
        "source": "English Wikipedia lists, page views (last 60 days) and language counts; Wikidata for the deep tail",
        "built": time.strftime("%Y-%m-%d"),
        "answers": main + deep,
        **extra,
    }


# Short names players type that neither Wikipedia nor Wikidata lists, by prompt
# and answer name. Each is added only when no answer already has it.
MORE_ALIASES: dict[str, dict[str, list[str]]] = {
    "sports": {"Roundnet": ["Spikeball"]},
    "instruments": {"Steelpan": ["Steel drum", "Steel drums", "Steel pan"]},
    "superheroes": {"Static": ["Static Shock"], "Jason Todd": ["Red Hood"], "Dick Grayson": ["Nightwing"],
                    "Kamala Khan": ["Ms Marvel"], "Miles Morales": ["Spider-Man Miles"]},
    "volcanoes": {"Yellowstone Caldera": ["Yellowstone", "Yellowstone supervolcano"]},
    "soccer_clubs": {"C.D. Guadalajara": ["Chivas", "Chivas Guadalajara"], "Club América": ["America"]},
    "paintings": {"The Great Wave off Kanagawa": ["The Great Wave", "Great Wave"]},
    "youtubers": {"Sidemen": ["The Sidemen"]},
    "books": {"The Lightning Thief": ["Percy Jackson"]},
}

# Prompts where the last word of a name is a fair answer on its own: a player
# who types "Mockingbird" means the best-known one, the Northern mockingbird.
HEAD_NOUNS = {"birds", "mammals"}
HEAD_SKIP = {"bird", "birds", "common", "mammal", "species", "family"}
LATIN_END = re.compile(r"(us|is|um|ae|ii|i|a|ensis)$")


def add_more_aliases(category: str, data: dict) -> None:
    """Hand aliases from MORE_ALIASES, then head nouns (HEAD_NOUNS), each only
    when no answer already has that name: never a second meaning."""
    answers = data["answers"]
    taken = {key(n) for a in answers for n in [a["name"], *a["aliases"]]}
    for a in answers:
        for alias in MORE_ALIASES.get(category, {}).get(a["name"], []):
            if key(alias) not in taken:
                a["aliases"].append(alias)
                taken.add(key(alias))
    if category not in HEAD_NOUNS:
        return
    # A head shared by two or more names is a group word ("warbler"), not a
    # species' own epithet ("acutidens").
    shared: dict[str, int] = {}
    for a in answers:
        words = a["name"].split()
        for n in (1, 2):
            if len(words) > n:
                k = key(" ".join(words[-n:]))
                shared[k] = shared.get(k, 0) + 1
    # Best known first: the main list is sorted by rank, the tail comes after.
    for a in answers:
        words = a["name"].split()
        # Skip scientific names ("Homo erectus" is no "Erectus").
        if len(words) == 2 and LATIN_END.search(words[1]) and words[1].islower():
            continue
        for n in (1, 2):
            # A two-word head starts with a describing word ("Blue heron"), not
            # the end of a place ("Zealand parrot").
            if len(words) <= n or (n == 2 and not words[-2][:1].islower()):
                continue
            head = " ".join(words[-n:])
            k = key(head)
            if len(k) >= 4 and k not in taken and k not in HEAD_SKIP and shared[k] >= 2:
                a["aliases"].append(head[0].upper() + head[1:])
                taken.add(k)


def deep_tail(spec: CategorySpec, core: list[Row]) -> list[Row]:
    """Niche answers past the ranked list, most sitelinks first (see `deep_pool`).

    A tail answer never takes a name or alias from the ranked list, and keeps an
    alias only when no other tail answer shares it. People get their surname
    alone only when nobody else in either list has it.
    """
    if not spec.deep_pool:
        return []
    sub = replace(
        spec,
        wd_where=spec.deep_where or spec.wd_where,
        wd_min_links=spec.deep_min_links,
        wd_pool=spec.deep_pool,
        include=spec.include if spec.deep_include is None else spec.deep_include,
    )
    core_titles = {r.title for r in core}
    pages = [p for p in wikidata_items(sub) if p["title"] not in core_titles and fits(p, sub)]
    seen = core_titles | {p["title"] for p in pages}
    pages += [p for p in candidates_from_titles(spec.deep_titles) if p["title"] not in seen]
    taken = {key(r.name) for r in core} | {key(a) for r in core for a in r.aliases}
    rows = [
        r
        for r in make_rows([(p["title"], float(SITELINKS.get(p["title"], 0))) for p in pages], spec.deep_pool + len(spec.deep_titles),
                           spec.comma_name, spec.alias_drop)
        if key(r.name) not in taken and r.name not in spec.skip_titles
    ]
    for r in rows:
        preferred: list[str] = []
        if spec.short_form:
            short = re.sub(spec.short_form, "", r.name).strip()
            if short and short != r.name:
                preferred.append(short)
        if spec.alias_drop:
            preferred.append(re.sub(spec.alias_drop, "", r.name, flags=re.I).strip())
        if clean_label(r.title) != r.name:
            preferred.append(clean_label(r.title))
        set_aliases(r, WD_ALIASES.get(r.title, []), preferred, spec.strict_aliases)
        r.aliases = r.aliases[:TAIL_ALIASES]
    tail_names = {key(r.name) for r in rows}
    count: dict[str, int] = {}
    for r in rows:
        for a in r.aliases:
            count[key(a)] = count.get(key(a), 0) + 1
    for r in rows:
        r.aliases = [a for a in r.aliases if key(a) not in taken | tail_names and count[key(a)] == 1]
    if spec.people:
        holders: dict[str, int] = {}
        for r in core + rows:
            s = surname(r.name)
            if s:
                holders[key(s)] = holders.get(key(s), 0) + 1
        used = taken | tail_names | set(count)
        for r in rows:
            s = surname(r.name)
            # A hand-added group or channel ("Dude Perfect") has no surname.
            if s and holders[key(s)] == 1 and key(s) not in used and r.title not in spec.deep_titles:
                r.aliases.append(s)
    return rows


HEAD_CUT = re.compile(r"\(|,|;| (?:in|of|from|by|based|who|that|for|on|at|and|with|known|born|founded)\b", re.I)


def desc_head(desc: str) -> str:
    """The kind of thing a description names: "American professional wrestler
    (born 1974)" gives "wrestler", "City in Brazil" gives "city"."""
    words = re.findall(r"[a-z]+", HEAD_CUT.split(desc.lower(), maxsplit=1)[0])
    if not words:
        return ""
    w = words[-1]
    return w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w


def famous_in_tail(
    spec: CategorySpec,
    core: list[Row],
    tail: list[Row],
    titles: list[str],
    fame: dict[str, int],
    languages: dict[str, int],
    descs: dict[str, str],
) -> list[tuple[Row, int]]:
    """Tail answers that are as well known as the ranked list's ranks 1 to 6,
    with the rank each would have there. The ranked list keeps its own ranks:
    each one found sits with the ranked answer it scores just above."""
    if not core or not tail:
        return []
    # Scored against every title the ranked list was scored against, so a
    # tail answer's score means the same as a ranked answer's.
    core_langs = sorted(float(languages.get(t, 0)) for t in titles)
    core_fame = sorted(float(fame.get(t, 0)) for t in titles)
    ranked_langs = sorted(float(languages.get(r.title, 0)) for r in core)
    floor = ranked_langs[len(ranked_langs) // 2]
    picks = [r for r in tail if SITELINKS.get(r.title, 0) - 1 >= floor]
    picks = sorted(picks, key=lambda r: -SITELINKS.get(r.title, 0))[:PROMOTE_AT_MOST]
    if not picks:
        return []
    heads: dict[str, int] = {}
    for r in core:
        h = desc_head(descs.get(r.title, ""))
        if h:
            heads[h] = heads.get(h, 0) + 1
    usual = {h for h, n in heads.items() if n >= PROMOTE_HEAD_SHARE * len(core)}
    tail_descs = {p["title"]: shortdesc(p) for p in candidates_from_titles([r.title for r in picks], warn=False)}
    picks = [r for r in picks if desc_head(tail_descs.get(r.title, "")) in usual]
    if not picks:
        return []
    titles = [r.title for r in picks]
    their_fame = fetch_lengths(titles) if spec.fame == "length" else fetch_pageviews(titles, spec.pageview_days)
    ranked = sorted(core, key=lambda r: (-r.score, r.name))
    ranks = assign_ranks(len(ranked))
    scores = [r.score for r in ranked]

    def share_below(ordered: list[float], v: float) -> float:
        # As percentiles() would give it if it had been one of the titles.
        below = bisect.bisect_left(ordered, v)
        equal = bisect.bisect_right(ordered, v) - below
        return min(1.0, (below + equal / 2) / max(1, len(ordered)))

    out: list[tuple[Row, int]] = []
    for r in picks:
        lang = float(SITELINKS.get(r.title, 0) - 1)
        score = VIEWS_WEIGHT * share_below(core_fame, float(their_fame.get(r.title, 0))) + (
            1 - VIEWS_WEIGHT
        ) * share_below(core_langs, lang)
        # Position among the ranked answers, best first: the first one it beats.
        i = next((j for j, s2 in enumerate(scores) if score > s2), len(scores))
        rank = ranks[min(i, len(ranks) - 1)]
        if rank < 7:
            out.append((Row(name=r.name, aliases=r.aliases, title=r.title, score=score), rank))
    return out


def build(spec: CategorySpec) -> tuple[dict, list[dict]]:
    print(f"[{spec.id}] gathering candidates…")
    # Hand-picked titles skip the description filter; list links must pass it.
    picked = [p for p in candidates_from_titles(spec.titles) if "disambiguation" not in (p.get("pageprops") or {})]
    seen = {p["title"] for p in picked}
    pages = [p for p in candidates_from_sources(spec.sources) if p["title"] not in seen]
    listed = seen | {p["title"] for p in pages}
    if spec.wd_where:
        pages += [p for p in wikidata_items(spec) if p["title"] not in listed]
        listed |= {p["title"] for p in pages}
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
    titles = [p["title"] for p in kept]
    if spec.fame == "length":
        print(f"[{spec.id}] {len(kept)} of {len(pages)} fit; fetching article lengths…")
        views = fetch_lengths(titles)
    else:
        print(f"[{spec.id}] {len(kept)} of {len(pages)} fit; fetching page views…")
        views = fetch_pageviews(titles, spec.pageview_days)
    print(f"[{spec.id}] counting other-language articles…")
    languages = fetch_language_counts(titles)
    scores = fame_scores(titles, views, languages)
    rows = make_rows([(t, scores[t]) for t in titles], spec.limit, spec.comma_name, spec.alias_drop)
    print(f"[{spec.id}] keeping {len(rows)}; fetching redirects…")
    with_redirects = rows[: max(1, round(len(rows) * spec.redirect_share))]
    redirects = fetch_redirects([r.title for r in with_redirects])
    for r in rows:
        preferred = list(spec.extra_aliases.get(r.name, []))
        if spec.short_form:
            short = re.sub(spec.short_form, "", r.name).strip()
            if short and short != r.name:
                preferred.append(short)
        if spec.alias_drop:
            preferred.append(re.sub(spec.alias_drop, "", r.name, flags=re.I).strip())
        if clean_label(r.title) != r.name:
            preferred.append(clean_label(r.title))
        set_aliases(r, redirects.get(r.title, []) + WD_ALIASES.get(r.title, []), preferred, spec.strict_aliases)
    finish_aliases(rows, spec.people)
    restore_extra_aliases(rows, spec.extra_aliases)
    tail = deep_tail(spec, rows)
    promoted: list[tuple[Row, int]] = []
    if tail:
        print(f"[{spec.id}] deep tail: {len(tail)} more answers; checking it for famous names…")
        promoted = famous_in_tail(spec, rows, tail, titles, views, languages, {p['title']: shortdesc(p) for p in kept})
        if promoted:
            print(f"[{spec.id}] {len(promoted)} tail answers ranked: " + ", ".join(f"{r.name} {k}" for r, k in promoted[:8]))
    data = to_category_json(spec, rows, tail, promoted)
    add_more_aliases(spec.id, data)
    if len(data["answers"]) < spec.min_answers:
        raise RuntimeError(f"only {len(data['answers'])} answers (need {spec.min_answers})")
    rejected = [{"title": p["title"], "desc": shortdesc(p)} for p in pages if p["title"] not in seen and not fits(p, spec)]
    return data, rejected


def main(argv: list[str]) -> int:
    wanted = set(argv)
    by_id = {s.id: s for s in CATEGORIES}
    # In the order given, so two runs can work through a list from both ends.
    specs = [by_id[i] for i in dict.fromkeys(argv) if i in by_id] if wanted else list(CATEGORIES)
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
