"""⑤の肢の関係の種類（relatedPastQuestions[].relation）が、画面の対応表にある値だけかを確かめる。

対応表に無い値は、画面に英語の値がそのまま出る（2026-12-14に `condition_check` が11肢で出ていた）。
validate_card もbundle生成もこの値の中身は見ないので、ここで止める。
"""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class RelatedRelationLabelTest(unittest.TestCase):
    def test_every_relation_has_a_label_on_screen(self) -> None:
        app = (ROOT / "static/app.js").read_text(encoding="utf-8")
        match = re.search(r"function relationLabel\(value\) \{ return \(\{(.*?)\}\)\[value\]", app)
        self.assertIsNotNone(match, "static/app.js の relationLabel が見つからない")
        labels = set(re.findall(r"(\w+):\s*\"", match.group(1)))
        self.assertIn("same_rule", labels)
        cards = json.loads((ROOT / "content/explanation_cards.json").read_text(encoding="utf-8"))["items"]
        unknown = sorted(
            f"{card['id']} {ref.get('choiceId')} {ref.get('relation')}"
            for card in cards
            for ref in card.get("relatedPastQuestions", [])
            if ref.get("relation") not in labels
        )
        self.assertEqual(unknown, [])

    def test_notes_name_the_exam_year(self) -> None:
        # 「今年の問8」と書くと、年が変わったときに誤りになる（2026-12-24に40件を「令和8年度の問8」へ直した）。
        cards = json.loads((ROOT / "content/explanation_cards.json").read_text(encoding="utf-8"))["items"]
        stale = [
            f"{card['id']} {ref.get('choiceId')}"
            for card in cards
            for ref in card.get("relatedPastQuestions", [])
            if "今年" in ref.get("note", "")
        ]
        self.assertEqual(stale, [])


if __name__ == "__main__":
    unittest.main()
