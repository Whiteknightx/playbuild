"""Offline tests. Run: python -m unittest -v"""
import json
import os
import tempfile
import unittest
from unittest import mock

import playbuild_scraper as p

HERE = os.path.dirname(os.path.abspath(__file__))


def fixture(name):
    with open(os.path.join(HERE, "fixtures", name), encoding="utf-8") as f:
        return f.read()


class SavedPages(unittest.TestCase):
    def test_search_result_app_id(self):
        [item] = json.loads(fixture("steam_search.json"))["items"]
        self.assertEqual(p.extract_app_id(item["logo"]), 5862810)

    def test_store_page_details(self):
        page = mock.MagicMock(status_code=200, text=fixture("steam_app.html"))
        with mock.patch.object(p.requests, "get", return_value=page):
            details = p.scrape_game_details(413150)
        self.assertEqual(details["tags"], ["Farming Sim", "RPG"])
        self.assertEqual(details["short_description"], "A farming life sim.")
        self.assertIn("country-life RPG", details["long_description"])


class NoData(unittest.TestCase):
    def test_header_comes_from_the_page_and_missing_image_has_no_colors(self):
        page = mock.MagicMock(status_code=200, text='<img class="game_header_image_full" src="https://x.test/ab12/header.jpg">')
        with mock.patch.object(p.requests, "get", return_value=page):
            self.assertEqual(p.scrape_game_details(1)["capsule_url"], "https://x.test/ab12/header.jpg")
        with mock.patch.object(p.requests, "get", side_effect=OSError):
            self.assertEqual(p.get_dominant_colors("https://x.test/header.jpg"), [])

    def test_empty_scrape_fails_and_writes_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = os.getcwd()
            os.chdir(tmp)
            try:
                with mock.patch.object(p, "get_games_for_tag", return_value=[]):
                    with self.assertRaises(SystemExit):
                        p.main()
                self.assertEqual(os.listdir("data/genres"), [])
                self.assertFalse(os.path.exists("data/global_tags.json"))
            finally:
                os.chdir(old)


if __name__ == "__main__":
    unittest.main()
