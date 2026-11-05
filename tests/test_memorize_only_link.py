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
        self.assertEqual(len(ids), 7)
        cards = json.loads((ROOT / "content" / "explanation_cards.json").read_text(encoding="utf-8"))["items"]
        by_id = {c["id"]: c for c in cards}
        for card_id in ids:
            self.assertIn(card_id, by_id)
            self.assertEqual(by_id[card_id]["learningType"], "memorize", card_id)
        self.assertIn('href: "tools/"', app)
        self.assertTrue((ROOT / "static" / "tools" / "index.html").exists())


if __name__ == "__main__":
    unittest.main()
