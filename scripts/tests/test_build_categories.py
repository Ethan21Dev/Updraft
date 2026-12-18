"""Offline tests for the category build script (no network)."""

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_categories as bc  # noqa: E402


SPEC = bc.CategorySpec(id="t", prompt="Name a thing", include=r"\bdog\b", exclude=r"\bfood\b", blank_title=r"hound")


class TopicTitleTests(unittest.TestCase):
    def test_sentence_case_titles_are_topics(self):
        for t in ["Open world", "Loot box", "Video game crash of 1983", "Hearthstone in esports"]:
            self.assertTrue(bc.is_topic_title(t), t)
        for t in ["Tetris", "Rock Band 2", "A Game About Digging a Hole", "Doom (1993 video game)", "Plants vs. Zombies"]:
            self.assertFalse(bc.is_topic_title(t), t)


class AssignRanks(unittest.TestCase):
    def test_every_band_used_for_a_long_list(self):
        ranks = bc.assign_ranks(700)
        self.assertEqual(len(ranks), 700)
        self.assertEqual(sorted(set(ranks)), [1, 2, 3, 4, 5, 6, 7])
        self.assertEqual(ranks, sorted(ranks))

    def test_band_sizes_follow_shares(self):
        ranks = bc.assign_ranks(1000)
        self.assertEqual(ranks.count(1), 60)
        self.assertEqual(ranks.count(7), 200)

    def test_small_and_empty_lists(self):
        self.assertEqual(bc.assign_ranks(0), [])
        ranks = bc.assign_ranks(54)
        self.assertEqual(ranks[0], 1)
        self.assertEqual(ranks[-1], 7)


class Shaping(unittest.TestCase):
    def test_key_matches_game_normalize(self):
        self.assertEqual(bc.key("The Beatles"), "beatles")
        self.assertEqual(bc.key("Beyoncé"), "beyonce")
        self.assertEqual(bc.key("Guns N' Roses"), "gunsnroses")
        self.assertEqual(bc.key("T-Rex"), "trex")
        self.assertEqual(bc.key("St. Petersburg"), bc.key("Saint Petersburg"))
        self.assertEqual(bc.key("Final Fantasy VII"), bc.key("Final Fantasy 7"))
        self.assertEqual(bc.key("Tromsø"), "tromso")
        self.assertEqual(bc.key("Malcolm X"), "malcolmx")

    def test_clean_label_drops_trailing_parenthetical(self):
        self.assertEqual(bc.clean_label("Nirvana (band)"), "Nirvana")
        self.assertEqual(bc.clean_label("Up"), "Up")

    def test_surname(self):
        self.assertEqual(bc.surname("Stephen Curry"), "Curry")
        self.assertEqual(bc.surname("Ken Griffey Jr."), "Griffey")
        self.assertIsNone(bc.surname("Prince"))
        self.assertIsNone(bc.surname("Lucy Liu"))  # surname too short to stand alone

    def test_comma_names_keep_the_place_only(self):
        rows = bc.make_rows([("Cartagena, Colombia", 9), ("Kingston, Jamaica", 8), ("Kingston, Norfolk Island", 1)], 5, comma_name=True)
        self.assertEqual([r.name for r in rows], ["Cartagena", "Kingston"])
        self.assertEqual(rows[1].title, "Kingston, Jamaica")

    def test_name_drop_shortens_the_shown_name(self):
        rows = bc.make_rows([("Samoyed dog", 9), ("Dog", 5), ("Portuguese Water Dog", 4), ("Taiwan Dog", 3)], 5, name_drop=r"\s+dog$")
        self.assertEqual([r.name for r in rows], ["Samoyed", "Dog", "Portuguese Water Dog", "Taiwan Dog"])
        self.assertEqual(rows[0].title, "Samoyed dog")

    def test_make_rows_dedupes_and_limits(self):
        rows = bc.make_rows([("Up (2009 film)", 5), ("Titanic (1997 film)", 90), ("Titanic", 3), ("Heat (1995 film)", 40)], 2)
        self.assertEqual([r.name for r in rows], ["Titanic", "Heat"])
        self.assertEqual(rows[0].title, "Titanic (1997 film)")

    def test_set_aliases_from_redirects(self):
        row = bc.Row("Beagle", [], "Beagle")
        bc.set_aliases(row, ["Beagel", "Beagles", "Beagle (dog)", "beagle", "Talk:Beagle", "12345"])
        self.assertEqual(sorted(row.aliases), ["Beagel", "Beagles"])

    def test_strict_aliases_keep_other_ways_to_write_the_name(self):
        row = bc.Row("Clash of Clans", [], "Clash of Clans")
        bc.set_aliases(row, ["COC", "X-Bow", "Archer Queen", "Clash of Clan"], strict=True)
        self.assertEqual(sorted(row.aliases), ["COC", "Clash of Clan"])
        gta = bc.Row("Grand Theft Auto V", [], "Grand Theft Auto V")
        bc.set_aliases(gta, ["GTA V", "GTA 5", "Michael De Santa"], ["GTA Five"], strict=True)
        self.assertEqual(gta.aliases, ["GTA Five", "GTA V", "GTA 5"])

    def test_redirects_to_parts_of_an_article_are_not_aliases(self):
        row = bc.Row("Beyoncé", [], "Beyoncé")
        bc.set_aliases(row, ["Queen Bey", "Beyoncé discography", "Formation World Tour", "List of songs by Beyoncé"])
        self.assertEqual(row.aliases, ["Queen Bey"])
        family = bc.Row("Family Guy", [], "Family Guy")
        bc.set_aliases(family, ["Griffin family"])
        self.assertEqual(family.aliases, ["Griffin family"])


class Fits(unittest.TestCase):
    def page(self, title, desc=None, disambig=False):
        props = {}
        if desc is not None:
            props["wikibase-shortdesc"] = desc
        if disambig:
            props["disambiguation"] = ""
        return {"title": title, "pageprops": props}

    def test_short_description_filter(self):
        self.assertTrue(bc.fits(self.page("Beagle", "Breed of dog"), SPEC))
        self.assertFalse(bc.fits(self.page("Dog food", "Food for a dog"), SPEC))
        self.assertFalse(bc.fits(self.page("Germany", "Country in Europe"), SPEC))

    def test_admin_areas_drop_but_cities_inside_them_stay(self):
        cities = next(s for s in bc.CATEGORIES if s.id == "world_cities")
        self.assertTrue(bc.fits(self.page("Mombasa", "City in Mombasa County, Kenya"), cities))
        self.assertTrue(bc.fits(self.page("Cali", "District and city in Valle del Cauca, Colombia"), cities))
        self.assertTrue(bc.fits(self.page("Darwin", "Capital city of Northern Territory, Australia"), cities))
        self.assertFalse(bc.fits(self.page("Gandaki", "Province of Nepal"), cities))
        self.assertFalse(bc.fits(self.page("Bandra", "Neighbourhood in Mumbai, India"), cities))
        self.assertFalse(bc.fits(self.page("Austin", "City in Texas, United States"), cities))

    def test_blank_description_falls_back_to_title(self):
        self.assertTrue(bc.fits(self.page("Afghan Hound"), SPEC))
        self.assertFalse(bc.fits(self.page("ISBN"), SPEC))

    def test_lists_and_disambiguation_pages_never_fit(self):
        self.assertFalse(bc.fits(self.page("List of dog breeds", "dog list"), SPEC))
        self.assertFalse(bc.fits(self.page("Pointer", "dog", disambig=True), SPEC))


class Aliases(unittest.TestCase):
    def test_clashing_aliases_are_dropped(self):
        rows = [
            bc.Row("Alpha Band", ["AB", "Shared"], "Alpha", 10),
            bc.Row("Beta Band", ["Shared", "Alpha Band"], "Beta", 5),
        ]
        bc.finish_aliases(rows, people=False)
        self.assertEqual(rows[0].aliases, ["AB"])
        self.assertEqual(rows[1].aliases, [])

    def test_surnames_go_to_their_only_holder_or_a_clear_star(self):
        names = [f"Filler Person{i:03d}" for i in range(100)]
        names[0] = "Stephen Curry"  # rank 1
        names[1] = "Mike Smithers"  # rank 1, but a namesake is close behind
        names[5] = "Jane Smithers"  # rank 1 too
        names[3] = "Giannis Antetokounmpo"
        names[60] = "Seth Curry"  # rank 5 or so
        rows = [bc.Row(n, [], n, 100 - i) for i, n in enumerate(names)]
        bc.finish_aliases(rows, people=True)
        self.assertIn("Curry", rows[0].aliases)
        self.assertNotIn("Curry", rows[60].aliases)
        self.assertNotIn("Smithers", rows[1].aliases + rows[5].aliases)
        self.assertIn("Antetokounmpo", rows[3].aliases)

    def test_hand_picked_aliases_come_first(self):
        row = bc.Row("Kobe Bryant", [], "Kobe Bryant", 1)
        bc.set_aliases(row, [f"Redirect {i}" for i in range(30)], ["Kobe"])
        self.assertEqual(row.aliases[0], "Kobe")
        self.assertEqual(len(row.aliases), bc.MAX_ALIASES)


class Fame(unittest.TestCase):
    def test_percentiles_share_ties(self):
        self.assertEqual(bc.percentiles({"a": 1, "b": 2, "c": 2, "d": 5}), {"a": 0.0, "b": 0.5, "c": 0.5, "d": 1.0})

    def test_a_news_spike_alone_does_not_win(self):
        titles = ["Steady", "Spike", "Mid", "Low", "Quiet"]
        views = {"Steady": 800, "Spike": 900, "Mid": 300, "Low": 200, "Quiet": 10}
        languages = {"Steady": 120, "Spike": 4, "Mid": 60, "Low": 40, "Quiet": 2}
        scores = bc.fame_scores(titles, views, languages)
        self.assertGreater(scores["Steady"], scores["Spike"])
        self.assertGreater(scores["Spike"], scores["Quiet"])


class Pageviews(unittest.TestCase):
    def test_sums_daily_views_and_skips_gaps(self):
        pages = [
            {"title": "Dog", "pageviews": {"2026-01-01": 10, "2026-01-02": None, "2026-01-03": 5}},
            {"title": "Nothing", "missing": True},
        ]
        self.assertEqual(bc.views_from_pages(pages), {"Dog": 15, "Nothing": 0})


class Output(unittest.TestCase):
    def test_sorted_by_views_and_ranked(self):
        rows = [bc.Row(f"Item {i}", [], f"I{i}", score=i) for i in range(100)]
        data = bc.to_category_json(SPEC, rows)
        self.assertEqual(data["answers"][0]["name"], "Item 99")
        self.assertEqual(data["answers"][0]["rank"], 1)
        self.assertEqual(data["answers"][-1]["name"], "Item 0")
        self.assertEqual(data["answers"][-1]["rank"], 7)
        self.assertEqual(data["prompt"], "Name a thing")

    def test_hand_added_answers_slot_in_by_rank(self):
        spec = bc.CategorySpec(id="x", prompt="Name a thing", extra_answers={"Extra": (2, ["Xtra"]), "Item 99": (7, [])})
        rows = [bc.Row(f"Item {i}", [], f"I{i}", score=i) for i in range(100)]
        answers = bc.to_category_json(spec, rows)["answers"]
        self.assertEqual(len(answers), 101)  # "Item 99" is already there
        self.assertEqual([a["rank"] for a in answers], sorted(a["rank"] for a in answers))
        self.assertIn({"name": "Extra", "aliases": ["Xtra"], "rank": 2}, answers)

    def test_sixty_categories_with_unique_ids(self):
        ids = [c.id for c in bc.CATEGORIES]
        self.assertEqual(len(ids), 60)
        self.assertEqual(len(set(ids)), 60)
        for c in bc.CATEGORIES:
            self.assertTrue(c.sources or c.titles or c.wd_where, c.id)

    def test_every_category_is_in_the_game_catalog(self):
        catalog = (Path(__file__).resolve().parents[2] / "src/data/catalog.ts").read_text()
        for c in bc.CATEGORIES:
            self.assertIn(f"id: '{c.id}'", catalog)

    def test_key_keeps_plus_and_sharp(self):
        self.assertNotEqual(bc.key("C++"), bc.key("C"))
        self.assertEqual(bc.key("C#"), bc.key("C Sharp"))

    def test_crude_nicknames_are_dropped(self):
        self.assertFalse(bc.good_alias("Big Cock Brock", "Brock Purdy"))
        self.assertTrue(bc.good_alias("Hitch", "Alfred Hitchcock"))

    def test_hand_picked_alias_may_be_a_number(self):
        rows = [bc.Row("Nineteen Eighty-Four", [], "N", score=1)]
        bc.restore_extra_aliases(rows, {"Nineteen Eighty-Four": ["1984"]})
        self.assertEqual(rows[0].aliases, ["1984"])

    def test_africa_is_the_54_un_member_states(self):
        self.assertEqual(len(bc.AFRICA), 54)
        self.assertEqual(len(set(bc.AFRICA)), 54)


class DeepTailTests(unittest.TestCase):
    def setUp(self):
        self._items = bc.wikidata_items
        self.pages = [
            ("Ann Leeds (golfer)", 9, "golfer", ["Ann Leeds", "Big Ann"]),
            ("Bo Ott", 4, "golfer", ["The Bomber", "Jo Ott"]),
            ("Cy Ott", 3, "golfer", ["The Bomber"]),
            ("Dee Ray", 7, "chef", []),
            ("Tiger Woods", 99, "golfer", []),
        ]
        for title, links, _, alts in self.pages:
            bc.SITELINKS[title] = links
            bc.WD_ALIASES[title] = alts
        bc.wikidata_items = lambda spec: [
            {"title": t, "pageprops": {"wikibase-shortdesc": d}} for t, _, d, _ in self.pages
        ]

    def tearDown(self):
        bc.wikidata_items = self._items

    def spec(self, **kw):
        base = dict(id="golfers", prompt="Name a golfer", include="golf", wd_where="?item wdt:P106 wd:Q1 .",
                    deep_pool=100, people=True)
        base.update(kw)
        return bc.CategorySpec(**base)

    def test_off_without_a_pool(self):
        self.assertEqual(bc.deep_tail(self.spec(deep_pool=0), []), [])

    def test_tail_skips_the_ranked_list_and_the_filter(self):
        core = [bc.Row(name="Tiger Woods", aliases=["Woods", "Big Ann"], title="Tiger Woods")]
        tail = bc.deep_tail(self.spec(), core)
        names = [r.name for r in tail]
        # Most sitelinks first; the chef fails the filter; the ranked answer isn't repeated.
        self.assertEqual(names, ["Ann Leeds", "Bo Ott", "Cy Ott"])
        by_name = {r.name: r for r in tail}
        # An alias the ranked list holds, or two tail answers share, goes; surnames
        # count only when nobody else has them.
        self.assertNotIn("Big Ann", by_name["Ann Leeds"].aliases)
        self.assertNotIn("The Bomber", by_name["Bo Ott"].aliases + by_name["Cy Ott"].aliases)
        self.assertIn("Leeds", by_name["Ann Leeds"].aliases)
        self.assertNotIn("Ott", by_name["Bo Ott"].aliases)

    def test_deep_include_overrides_the_filter(self):
        names = [r.name for r in bc.deep_tail(self.spec(deep_include="chef"), [])]
        self.assertEqual(names, ["Dee Ray"])

    def test_tail_lands_after_the_ranked_list_at_rank_7(self):
        spec = self.spec()
        core = [bc.Row(name=f"Player {i}", aliases=[], title=f"Player {i}", score=float(100 - i)) for i in range(14)]
        data = bc.to_category_json(spec, core, bc.deep_tail(spec, core))
        self.assertEqual(data["deep"], 14)
        self.assertEqual([a["rank"] for a in data["answers"][14:]], [7] * 4)
        self.assertEqual(data["answers"][0]["rank"], 1)


class FamousInTail(unittest.TestCase):
    """A famous name that only reached the deep tail gets the rank its fame earns."""

    def setUp(self):
        self._links, self._titles, self._lengths = dict(bc.SITELINKS), bc.candidates_from_titles, bc.fetch_lengths
        self.core = [bc.Row(name=f"Player {i}", aliases=[], title=f"Player {i}") for i in range(100)]
        self.titles = [r.title for r in self.core]
        # Player 0 is best known: most bytes and most languages.
        self.fame = {t: 1000 - 10 * i for i, t in enumerate(self.titles)}
        self.langs = {t: 100 - i for i, t in enumerate(self.titles)}
        scores = bc.fame_scores(self.titles, self.fame, self.langs)
        for r in self.core:
            r.score = scores[r.title]
        self.descs = {t: "American professional wrestler" for t in self.titles}
        tail_desc = {"Star": "Mexican professional wrestler (born 1974)", "Boxer": "American boxer",
                     "Nobody": "American professional wrestler", "Mid": "Professional wrestler"}
        bc.SITELINKS.update({"Star": 100, "Boxer": 120, "Nobody": 5, "Mid": 60})
        bc.candidates_from_titles = lambda ts, warn=True: [
            {"title": t, "pageprops": {"wikibase-shortdesc": tail_desc[t]}} for t in ts]
        bc.fetch_lengths = lambda ts: {"Star": 2000, "Boxer": 5000, "Nobody": 900, "Mid": 500}
        self.tail = [bc.Row(name=t, aliases=[], title=t, score=0.0) for t in ["Boxer", "Star", "Mid", "Nobody"]]

    def tearDown(self):
        bc.SITELINKS.clear()
        bc.SITELINKS.update(self._links)
        bc.candidates_from_titles, bc.fetch_lengths = self._titles, self._lengths

    def found(self):
        spec = bc.CategorySpec(id="w", prompt="Name a wrestler", fame="length")
        return {r.name: rank for r, rank in bc.famous_in_tail(spec, self.core, self.tail, self.titles,
                                                              self.fame, self.langs, self.descs)}

    def test_only_famous_names_of_the_right_kind_move(self):
        found = self.found()
        # The star outranks everyone; the boxer is someone else's answer; the
        # niche name stays at rank 7.
        self.assertEqual(found["Star"], 1)
        self.assertNotIn("Boxer", found)
        self.assertNotIn("Nobody", found)
        self.assertIn(found["Mid"], range(2, 7))

    def test_moved_names_leave_the_tail(self):
        spec = bc.CategorySpec(id="w", prompt="Name a wrestler", fame="length")
        promoted = bc.famous_in_tail(spec, self.core, self.tail, self.titles, self.fame, self.langs, self.descs)
        data = bc.to_category_json(spec, self.core, self.tail, promoted)
        names = [a["name"] for a in data["answers"]]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(data["deep"], 100 + len(promoted))
        self.assertLess(names.index("Star"), data["deep"])
        self.assertGreater(names.index("Boxer"), data["deep"] - 1)
        ranks = [a["rank"] for a in data["answers"][: data["deep"]]]
        self.assertEqual(ranks, sorted(ranks))

    def test_desc_head(self):
        self.assertEqual(bc.desc_head("American professional wrestler (born 1974)"), "wrestler")
        self.assertEqual(bc.desc_head("City in Brazil"), "city")
        self.assertEqual(bc.desc_head("Painting by Leonardo da Vinci"), "painting")
        self.assertEqual(bc.desc_head("English rock bands"), "band")
        self.assertEqual(bc.desc_head(""), "")


if __name__ == "__main__":
    unittest.main()
