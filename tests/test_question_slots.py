"""問番号ごとの出題傾向（static/question-slots/）のデータと書き出しの整合。"""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts" / "question_slots"))

import build  # noqa: E402
import build_cards_by_slot  # noqa: E402
import slots_data  # noqa: E402


class QuestionSlotsTest(unittest.TestCase):
    def test_all_sixty_numbers_with_ten_recent_years(self):
        self.assertEqual(sorted(slots_data.S), list(range(1, 61)))
        groups = {g[1] for g in slots_data.GROUPS}
        for n, s in slots_data.S.items():
            self.assertIn(s["group"], groups, n)
            if n <= 57:
                self.assertEqual(len(s["years"].split("／")), 10, n)
            self.assertTrue((s["p"] is None) != (s["ev"] is None), n)
            if s["ev"] is not None:
                self.assertLessEqual(s["ev"], s["max"], n)

    def test_points_add_up_to_the_exam(self):
        total = sum(s["max"] for s in slots_data.S.values())
        general = sum(s["max"] for s in slots_data.S.values() if s["group"] == "chishiki")
        self.assertEqual(total, 300)
        self.assertEqual(general, 56)

    def test_card_links_use_existing_card_ids(self):
        items = json.loads((ROOT / "content" / "explanation_cards.json").read_text())["items"]
        ids = {c["id"] for c in items}
        cards = json.loads((ROOT / "scripts" / "question_slots" / "cards_by_slot.json").read_text())
        for n, cids in cards.items():
            self.assertTrue(1 <= int(n) <= 60)
            self.assertLessEqual(len(cids), 200)
            for cid in cids:
                self.assertIn(cid, ids, n)

    def test_written_html_is_up_to_date(self):
        current = (ROOT / "static" / "question-slots" / "index.html").read_text()
        self.assertEqual(current, build.build(), "build.py --write で書き出し直す")
        current_json = (ROOT / "static" / "question-slots" / "slots.json").read_text()
        self.assertEqual(current_json, build.slots_json(), "build.py --write で書き出し直す")

    def test_generate_cards_by_slot_rules(self):
        """平成28年度以降優先・旧10年補完は行政法のずれ枠(11〜26)を除く・回数降順ID昇順。"""
        card_ids = {"c-recent", "c-r8", "c-arch-ok", "c-arch-shift", "c-untested"}
        audit = [
            {
                "cardId": "c-recent",
                "recent": {"questionKeys": ["2018-q11", "2020-q11"]},
                "archive": {"questionKeys": ["2013-q16"]},
                "crossSubject": [{"questionKey": "2024-q26"}],
            },
            {
                "cardId": "c-r8",
                "recent": {"questionKeys": []},
                "exam2026": {"questionKeys": ["2026-q11"]},
            },
            {
                "cardId": "c-arch-ok",
                "recent": {"questionKeys": []},
                "archive": {"questionKeys": ["2007-q35"], "questionIds": ["arch:1"]},
            },
            {
                "cardId": "c-arch-shift",
                "recent": {"questionKeys": []},
                "archive": {"questionKeys": ["2013-q16"]},
            },
            {
                "cardId": "c-untested",
                "recent": {"questionKeys": []},
                "archive": {"questionKeys": []},
            },
            {
                "cardId": "c-unknown",
                "recent": {"questionKeys": ["2024-q1"]},
            },
        ]
        got = build_cards_by_slot.generate_cards_by_slot(
            card_ids, audit, {"arch:1": 36}
        )
        self.assertEqual(got, {
            "11": ["c-recent", "c-r8"],
            "26": ["c-recent"],
            "35": ["c-arch-ok"],
            "36": ["c-arch-ok"],
        })

    def test_cards_by_slot_matches_frequency_audit(self):
        if not build_cards_by_slot.audit_path().is_file():
            self.skipTest("頻出度監査正本が無い環境なので飛ばす")
        expected = build_cards_by_slot.format_json(build_cards_by_slot.build_from_disk())
        current = (ROOT / "scripts" / "question_slots" / "cards_by_slot.json").read_text(encoding="utf-8")
        self.assertEqual(
            current,
            expected,
            "build_cards_by_slot.py --write と build.py --write で書き出し直す",
        )


if __name__ == "__main__":
    unittest.main()
