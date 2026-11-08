"""「判例の言い回し」（static/case-phrases/）の正本 content.md を確かめる。"""
import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "static" / "case-phrases"
FIELDS = ("言い回し", "判例", "重さ", "意味", "ひっかけ", "過去問")
EXAM = re.compile(r"^((?:平成|令和)(?:元|\d+)年)(度)?問(\d+)(?:肢([^○×]+))?([○×])?$")


def items():
    text = re.sub(r"<!--.*?-->", "", (PAGE / "content.md").read_text(encoding="utf-8"), flags=re.S)
    found, item = [], None
    for line in text.splitlines():
        m = re.match(r"^\s*(?:-\s+)?(言い回し|判例|重さ|意味|ひっかけ|過去問|カード)\s*::\s*(.*)$", line)
        if not m:
            continue
        if m.group(1) == "言い回し":
            item = {}
            found.append(item)
        item[m.group(1)] = m.group(2).strip()
    return found


class CasePhrasesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.items = items()
        self.links = json.loads((ROOT / "static/simple-rules/exam-links.json").read_text(encoding="utf-8"))
        cards = json.loads((ROOT / "content/explanation_cards.json").read_text(encoding="utf-8"))["items"]
        self.card_ids = {card["id"] for card in cards}

    def test_every_item_has_the_fields(self) -> None:
        self.assertGreaterEqual(len(self.items), 15)
        for item in self.items:
            for field in FIELDS:
                self.assertTrue(item.get(field), (item.get("言い回し"), field))

    def test_exam_refs_are_real(self) -> None:
        # 令和8年度（度付き）は合格道場のページができるまでリンクが無い。ほかは問番号が実在すること。
        for item in self.items:
            for token in item["過去問"].split():
                m = EXAM.match(token)
                self.assertIsNotNone(m, token)
                if m.group(2):
                    self.assertEqual("令和8年", m.group(1), token)
                    continue
                self.assertIn(m.group(1) + "問" + m.group(3), self.links, token)

    def test_cards_exist(self) -> None:
        for item in self.items:
            for card_id in item.get("カード", "").split():
                self.assertIn(card_id, self.card_ids, card_id)

    def test_truth_marks_match_the_answers_when_the_data_is_here(self) -> None:
        # 非公開編集データがある環境だけで、○×を正解番号から求めた肢の正誤と照らす。
        sys.path.insert(0, str(ROOT / "scripts/simple_rules"))
        import measure  # noqa: E402
        if not measure.data_dir().exists():
            self.skipTest("past exam data is not here")
        truth = {(r["era"], r["number"], r["label"]): r["truth"] for r in measure.load_rows()}
        checked = 0
        for item in self.items:
            for token in item["過去問"].split():
                m = EXAM.match(token)
                if m.group(2) or not m.group(4) or not m.group(5):
                    continue
                key = (m.group(1), int(m.group(3)), m.group(4))
                if key in truth:
                    self.assertEqual(truth[key], m.group(5) == "○", token)
                    checked += 1
        self.assertGreaterEqual(checked, 20)

    def test_page_does_not_write(self) -> None:
        script = (PAGE / "app.js").read_text(encoding="utf-8")
        self.assertNotIn("POST", script)
        self.assertNotIn("localStorage", script)


if __name__ == "__main__":
    unittest.main()
