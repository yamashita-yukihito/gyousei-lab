"""⑤の×の肢の「誤っている箇所」の正本 static/assets/related-spots.json を確かめる。"""
import json
import os
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(os.environ.get("GYOUSEI_DATA_ROOT", Path.home() / ".local/share/yuki-services/gyousei-lab/authoring")) / "canonical/related_question_source.json"


class RelatedSpotsTest(unittest.TestCase):
    def setUp(self) -> None:
        self.spots = json.loads((ROOT / "static/assets/related-spots.json").read_text(encoding="utf-8"))["spots"]

    def test_spots_belong_to_section_five_and_are_short(self) -> None:
        cards = json.loads((ROOT / "content/explanation_cards.json").read_text(encoding="utf-8"))["items"]
        used = {ref["choiceId"] for card in cards for ref in card.get("relatedPastQuestions", [])}
        self.assertGreaterEqual(len(self.spots), 100)
        for choice_id, spot in self.spots.items():
            self.assertIn(choice_id, used)
            self.assertTrue(2 <= len(spot) <= 60, choice_id)

    @unittest.skipUnless(SOURCE.exists(), "⑤の出典の記録が無い環境")
    def test_spot_is_in_a_false_choice_exactly_once(self) -> None:
        choices = {c["choiceId"]: c for c in json.loads(SOURCE.read_text(encoding="utf-8"))["choices"]}
        for choice_id, spot in self.spots.items():
            choice = choices[choice_id]
            # ○の肢には印を付けない（誤っている箇所が無い）
            self.assertFalse(choice["currentEvaluation"], choice_id)
            self.assertEqual(choice["officialOriginalText"].count(spot), 1, choice_id)

    def test_pages_read_the_same_file_and_the_color_rules(self) -> None:
        app = (ROOT / "static/app.js").read_text(encoding="utf-8")
        self.assertIn('read("assets/related-spots.json", "json")', app)
        page = (ROOT / "static/index.html").read_text(encoding="utf-8")
        self.assertLess(page.index("assets/text-marks.js"), page.index("app.js?v="))
        analysis = (ROOT / "static/exam-analysis-2026/index.html").read_text(encoding="utf-8")
        self.assertIn("../assets/related-spots.json", analysis)
        self.assertIn("../assets/text-marks.js", analysis)


if __name__ == "__main__":
    unittest.main()
