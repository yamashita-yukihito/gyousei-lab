"""処分性・原告適格・訴えの利益のカードに、暗記クイズへの入口を出す（AGENTS.md §5.1、2026-11-05）。"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class MemorizeOnlyLinkTest(unittest.TestCase):
    def test_listed_cards_exist_and_link_to_tools(self) -> None:
        app = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        block = re.search(r"MEMORIZE_ONLY_CARD_IDS = new Set\(\[(.*?)\]\)", app, re.S)
        self.assertIsNotNone(block)
        ids = re.findall(r'"([^"]+)"', block.group(1))
        self.assertEqual(len(ids), 10)
        cards = json.loads((ROOT / "content" / "explanation_cards.json").read_text(encoding="utf-8"))["items"]
        by_id = {c["id"]: c for c in cards}
        for card_id in ids:
            self.assertIn(card_id, by_id)
            self.assertEqual(by_id[card_id]["learningType"], "memorize", card_id)
        self.assertIn('href: "tools/"', app)
        self.assertTrue((ROOT / "static" / "tools" / "index.html").exists())

    def test_quiz_set_links_point_to_existing_sets_and_cards(self) -> None:
        app = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        sets = re.search(r"const QUIZ_SETS = \{(.*?)\};", app, re.S).group(1)
        set_names = set(re.findall(r'"?([a-z-]+)"?:\s*"', sets))
        mapping = re.search(r"const QUIZ_SET_BY_CARD = \{(.*?)\};", app, re.S).group(1)
        pairs = re.findall(r'"([^"]+)":\s*"([^"]+)"', mapping)
        self.assertTrue(pairs)
        cards = {c["id"] for c in json.loads((ROOT / "content" / "explanation_cards.json").read_text(encoding="utf-8"))["items"]}
        for card_id, set_name in pairs:
            self.assertIn(card_id, cards)
            self.assertIn(set_name, set_names)
            self.assertTrue((ROOT / "static" / "tools" / f"{set_name}.html").exists(), set_name)
            self.assertTrue((ROOT / "static" / "tools" / "data" / f"{set_name}.json").exists(), set_name)


if __name__ == "__main__":
    unittest.main()
