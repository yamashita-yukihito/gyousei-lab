"""読みのたすけ（static/assets/plain-words.js・plain-words.json）の検査（2026-11-06）。

- 難しい語（terms）は回答前から出す。利用者は答えを先に表示して解くので、言い換えに答えの手がかりが入ってもよい（2026-11-06）。
- 過去問で狙われる言い回し（patterns）は回答後だけ出す。各ページが回答済みの目印 data-pw-answered を付ける。
- 共通JSは1本。ラボ全体（カード・演習D案・マップ・常識・テクニック・暗記クイズほか）が読む。
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATIC = ROOT / "static"
NODE = shutil.which("node") or "/opt/homebrew/bin/node"
DICT = json.loads((STATIC / "assets/plain-words.json").read_text(encoding="utf-8"))

PAGES = [
    "index.html",
    *(f"{name}-d/index.html" for name in ("minpo", "gyosei", "kenpo", "shoho", "kiso", "chishiki")),
    *(f"{name}-map/index.html" for name in ("minpo", "gyosei", "kenpo", "shoho", "kiso", "chishiki")),
    *(f"{name}/index.html" for name in ("memorize-map", "simple-rules", "technique", "legal-doctrines", "case-phrases", "exam-practice", "numbers", "reading-schema", "written-patterns")),
    "tools/quiz2.html", "tools/quiz3.html", "tools/quiz99.html",
    *(f"tools/{p.stem}.html" for p in sorted((STATIC / "tools/data").glob("*.json"))),
]


class PlainWordsTest(unittest.TestCase):
    def test_dictionary_shape(self) -> None:
        seen: dict[str, str] = {}
        for kind, key in (("terms", "plain"), ("patterns", "note")):
            words_in_kind: set[str] = set()
            for entry in DICT[kind]:
                self.assertIsInstance(entry["w"], list, entry)
                self.assertTrue(entry["w"], entry)
                self.assertTrue(entry[key].strip(), entry)
                self.assertLessEqual(len(entry[key]), 130, entry["w"])
                for word in entry["w"]:
                    self.assertNotIn(word, words_in_kind, (kind, word))
                    words_in_kind.add(word)
            seen[kind] = str(len(words_in_kind))

    def test_every_page_loads_the_script_once(self) -> None:
        for page in PAGES:
            text = (STATIC / page).read_text(encoding="utf-8")
            self.assertEqual(text.count("assets/plain-words.js?v="), 1, page)

    def test_pages_mark_answered_questions(self) -> None:
        app = (STATIC / "app.js").read_text(encoding="utf-8")
        self.assertIn('toggleAttribute("data-pw-answered"', app)
        drill = (STATIC / "minpo-d/app.js").read_text(encoding="utf-8")
        self.assertIn("if (reading || answered) card.dataset.pwAnswered = '1';", drill)
        practice = (STATIC / "exam-practice/app.js").read_text(encoding="utf-8")
        self.assertIn('if (visible) card.dataset.pwAnswered = "1";', practice)
        script = (STATIC / "assets/plain-words.js").read_text(encoding="utf-8")
        self.assertIn('const ANSWERED = "[data-pw-answered], .qitem.is-ok, .qitem.is-ng, .question.answer-true, .question.answer-false";', script)

    def test_matching_prefers_longer_words(self) -> None:
        check = r"""
const P = require(process.argv[1]);
const data = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const terms = P.compile(data.terms);
const patterns = P.compile(data.patterns);
const words = (text, c) => P.findAll(text, c).map((h) => text.slice(h.start, h.end));
console.log(JSON.stringify({
  a: words('原告適格がない原告は、審査請求人として再審査請求をした。', terms),
  b: words('行審法は、国または公共団体の機関の法規に適合しない行為の是正を求める審査請求で、自己の法律上の利益にかかわらない資格でするものについても規定している。', patterns),
  c: words('執行停止は重大な損害を避けるため緊急の必要があるとき。', patterns),
}));
"""
        out = subprocess.run([NODE, "-e", check, str(STATIC / "assets/plain-words.js"), str(STATIC / "assets/plain-words.json")],
                             capture_output=True, text=True, check=True).stdout
        result = json.loads(out)
        self.assertEqual(result["a"], ["原告適格", "審査請求", "再審査請求"])
        self.assertEqual(result["b"], ["自己の法律上の利益にかかわらない資格"])
        self.assertEqual(result["c"], ["重大な損害"])

    def test_negated_words_have_their_own_entry(self) -> None:
        """「不動産」の中の「動産」に、逆の意味の説明を付けない（2026-12-25に見つけた）。"""
        words = {word for term in DICT["terms"] for word in term["w"]}
        for whole, inner in (("不動産", "動産"), ("非公開会社", "公開会社"), ("無催告解除", "催告解除"), ("未成年後見人", "成年後見人")):
            self.assertIn(inner, words)
            self.assertIn(whole, words, f"{inner} の説明が {whole} の中に出てしまう")


if __name__ == "__main__":
    unittest.main()
