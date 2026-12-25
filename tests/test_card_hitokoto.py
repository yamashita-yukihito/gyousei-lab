"""カードの「ひとこと」（static/assets/card-hitokoto.json）の検査（2026-11-06）。

- 問題文（A）のすぐ下に出す、ニュースや身近な場面でピンとくる柔らかい一言。利用者の依頼。
- 全カードに1つずつ持つ。カードを足したら同じ作業でここにも書く。
- 装飾を外して40字以内（利用者が「長すぎて脳が疲れる」と指示）。記法は **太字** ==黄== !!赤!! だけ。
- 答えが分かる文なので、回答後か「解く前に答えを表示」のときだけ出す（app.js の renderStudyHints）。
"""
from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARDS = json.loads((ROOT / "content/explanation_cards.json").read_text(encoding="utf-8"))["items"]
HITOKOTO = json.loads((ROOT / "static/assets/card-hitokoto.json").read_text(encoding="utf-8"))["cards"]
MARKUP = re.compile(r"(\*\*[^*\n]+\*\*|==[^=\n]+==|!![^!\n]+!!)")


class CardHitokotoTest(unittest.TestCase):
    def test_every_card_has_one(self) -> None:
        ids = [card["id"] for card in CARDS]
        self.assertEqual(sorted(ids), sorted(HITOKOTO), "カードの ID と ひとこと の ID が一致しない")

    def test_short_and_markup_closed(self) -> None:
        for card_id, text in HITOKOTO.items():
            plain = MARKUP.sub(lambda m: m.group(0)[2:-2], text)
            self.assertTrue(plain.strip(), card_id)
            self.assertLessEqual(len(plain), 40, card_id)
            for mark in ("**", "==", "!!", "__", "%%", "@@"):
                self.assertNotIn(mark, plain, card_id)
            # 太字などは途中で折り返さない（styles.css の nowrap）。全角20字でスマホ幅からはみ出した（2026-12-25）
            for part in MARKUP.findall(text):
                width = sum(0.5 if char.isascii() else 1 for char in part[2:-2])
                self.assertLessEqual(width, 18, card_id)

    def test_shown_only_when_answer_is_visible(self) -> None:
        app = (ROOT / "static/app.js").read_text(encoding="utf-8")
        self.assertIn('read("assets/card-hitokoto.json", "json")', app)
        self.assertIn("const hitokoto = visible ? cardHints.hitokoto[studyCardId(item)] : \"\";", app)
        html = (ROOT / "static/index.html").read_text(encoding="utf-8")
        self.assertIn('<p id="study-hitokoto" class="study-hitokoto" hidden></p>', html)


if __name__ == "__main__":
    unittest.main()
