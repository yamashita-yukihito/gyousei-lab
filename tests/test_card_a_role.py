"""カードのAの印（物差し／当てはめ）の正本 static/assets/card-a-role.json を確かめる。"""
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class CardARoleTest(unittest.TestCase):
    def test_roles_point_to_real_cards_and_known_values(self) -> None:
        roles = json.loads((ROOT / "static/assets/card-a-role.json").read_text(encoding="utf-8"))["cards"]
        cards = {c["id"] for c in json.loads((ROOT / "content/explanation_cards.json").read_text(encoding="utf-8"))["items"]}
        self.assertGreaterEqual(len(roles), 50)
        for card_id, role in roles.items():
            self.assertIn(card_id, cards)
            self.assertIn(role, {"rule", "application"}, card_id)

    def test_screen_uses_the_same_names_as_section_five(self) -> None:
        app = (ROOT / "static/app.js").read_text(encoding="utf-8")
        self.assertIn('read("assets/card-a-role.json", "json")', app)
        self.assertEqual(2, app.count('"物差し（一般論）"'))
        self.assertEqual(2, app.count('"当てはめ（この事件の結論）"'))


if __name__ == "__main__":
    unittest.main()
