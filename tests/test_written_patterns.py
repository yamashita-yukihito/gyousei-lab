"""記述の型を読む（static/written-patterns/、2026-11-06）の検査。

- 回答例は要素（point）ごとに区切り、ポイントの数と番号が一致すること。
- 回答例は「40字程度」の幅（30〜50字）に収まること。
- 過去問リンクは exam-links.json にある問番号だけ、関連カードは実在するIDだけ。
- 問題文は原文を写さない（取得元の問題文と長い一致がないこと。取得元が手元にあるときだけ確かめる）。
"""
from __future__ import annotations

import json
import os
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = ROOT / "static/written-patterns"
DATA = json.loads((PAGE / "questions.json").read_text(encoding="utf-8"))
LINKS = json.loads((ROOT / "static/simple-rules/exam-links.json").read_text(encoding="utf-8"))
CARDS = {c["id"] for c in json.loads((ROOT / "content/explanation_cards.json").read_text(encoding="utf-8"))["items"]}
ERA_BASE = {"平成": 1988, "令和": 2018}
MARKUP = re.compile(r"(\*\*|__|==|!!|%%|@@)(.+?)\1")
DATA_ROOT = Path(os.environ.get("GYOUSEI_DATA_ROOT", Path.home() / ".local/share/yuki-services/gyousei-lab/authoring"))


def exam_year(era: str) -> int:
    name, number = era[:2], era[2:].rstrip("年")
    return ERA_BASE[name] + (1 if number == "元" else int(number))


class WrittenPatternsTest(unittest.TestCase):
    def test_shape(self) -> None:
        ids = set()
        for q in DATA["questions"]:
            self.assertNotIn(q["id"], ids)
            ids.add(q["id"])
            self.assertIn(q["number"], (44, 45, 46), q["id"])
            self.assertTrue(q["pattern"].strip() and q["advice"].strip(), q["id"])
            # 問題はセリフ（who あり）と地の文（who なし）の並び。セリフを最低1つ入れる。
            self.assertTrue(q["story"], q["id"])
            self.assertTrue(any(line.get("who") for line in q["story"]), q["id"])
            for line in q["story"]:
                self.assertTrue(line["text"].strip(), q["id"])
                self.assertLessEqual(set(line), {"who", "text", "note", "hints"}, q["id"])
            # 答えの要素は、どれも問題の中の「← ここが〜」から1回以上たどれること（2026-11-06）。
            hinted = {h["point"] for line in q["story"] for h in line.get("hints", []) if "point" in h}
            self.assertEqual(hinted, set(range(1, len(q["points"]) + 1)), q["id"])
            self.assertTrue(q["asks"], q["id"])
            used = sorted({part["point"] for part in q["answer"] if "point" in part})
            self.assertEqual(used, list(range(1, len(q["points"]) + 1)), q["id"])
            self.assertLessEqual(len(q["points"]), 4, q["id"])
            for point in q["points"]:
                for key in ("label", "write", "confuse", "partial"):
                    self.assertTrue(point[key].strip(), (q["id"], key))
            length = len("".join(part["text"] for part in q["answer"]))
            self.assertTrue(30 <= length <= 50, (q["id"], length))

    def test_links_and_cards_exist(self) -> None:
        for q in DATA["questions"]:
            self.assertIn(f"{q['era']}問{q['number']}", LINKS, q["id"])
            for card_id in q.get("cardIds", []):
                self.assertIn(card_id, CARDS, (q["id"], card_id))

    def test_plain_text_is_not_copied(self) -> None:
        extracted = list((DATA_ROOT / "all_subjects").glob("*/extracted/*/*.json"))
        if not extracted:
            self.skipTest("取得元の問題データが無い環境")
        source = {}
        for path in extracted:
            raw = json.loads(path.read_text(encoding="utf-8"))
            source[(raw["examYear"], raw["questionNumber"])] = raw.get("questionText", "")
        for q in DATA["questions"]:
            original = source.get((exam_year(q["era"]), q["number"]), "")
            plain = MARKUP.sub(r"\2", "".join(line["text"] for line in q["story"]))
            for start in range(0, max(0, len(plain) - 30)):
                self.assertNotIn(plain[start:start + 30], original, q["id"])

    def test_markup_is_closed(self) -> None:
        for q in DATA["questions"]:
            texts = [q["advice"], *q["asks"], *(line["text"] for line in q["story"])]
            texts += [h["text"] for line in q["story"] for h in line.get("hints", [])]
            texts += [q["lawNote"]] if q.get("lawNote") else []
            texts += DATA.get("trends", [])
            texts += [p[k] for p in q["points"] for k in ("confuse", "partial")]
            for text in texts:
                rest = MARKUP.sub("", text)
                for token in ("**", "__", "==", "!!", "%%", "@@"):
                    self.assertNotIn(token, rest, (q["id"], text[:30]))

    def test_exam_references_resolve(self) -> None:
        # 本文の「令和3年問45」は、ページ内の問か合格道場の問題ページへのリンクになる（2026-11-07）。
        ids = {q["id"] for q in DATA["questions"]}
        ref = re.compile(r"(平成|令和)(元|\d+)年問(\d+)")
        found = 0
        for text in re.findall(r'"([^"]*)"', (PAGE / "questions.json").read_text(encoding="utf-8")):
            for era, year, number in ref.findall(text):
                found += 1
                page_id = ("r" if era == "令和" else "h") + ("1" if year == "元" else year) + "-" + number
                self.assertTrue(page_id in ids or f"{era}{year}年問{number}" in LINKS, (era, year, number))
        self.assertGreater(found, 30)

    def test_page_loads_scripts(self) -> None:
        html = (PAGE / "index.html").read_text(encoding="utf-8")
        self.assertEqual(html.count("app.js?v="), 1)
        self.assertEqual(html.count("../assets/plain-words.js?v="), 1)


if __name__ == "__main__":
    unittest.main()
