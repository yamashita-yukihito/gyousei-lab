"""暗記クイズ（static/tools/）のセットの検査（2026-11-05）。

- 問題の正本は static/tools/data/<セット>.json。choices の1つ目が正解。
- 出典は exam-links.json にある問番号だけ。
- ページ（<セット>.html）は scripts/tools_quiz/build.py が書き出したものと一致する。
- 入口（tools/index.html）から全セットへリンクがある。
"""
from __future__ import annotations

import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("tools_quiz_build", ROOT / "scripts/tools_quiz/build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)


class ToolsQuizTest(unittest.TestCase):
    def setUp(self) -> None:
        self.links = json.loads((ROOT / "static/simple-rules/exam-links.json").read_text(encoding="utf-8"))
        self.sets = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((ROOT / "static/tools/data").glob("*.json"))}

    def test_sets_are_valid(self) -> None:
        self.assertTrue(self.sets)
        for name, data in self.sets.items():
            self.assertEqual(build.check(name, data, self.links), [], name)

    def test_pages_are_built_from_data(self) -> None:
        for name, data in self.sets.items():
            page = (ROOT / "static/tools" / f"{name}.html").read_text(encoding="utf-8")
            self.assertEqual(page, build.page(name, data), f"{name}.html が古い。build.py --write で書き出し直す")

    def test_index_links_every_set(self) -> None:
        index = (ROOT / "static/tools/index.html").read_text(encoding="utf-8")
        for name in self.sets:
            self.assertIn(f'href="{name}.html"', index)

    def test_engine_writes_nothing_to_the_server(self) -> None:
        engine = (ROOT / "static/tools/quiz-engine.js").read_text(encoding="utf-8")
        self.assertNotIn("method:", engine)
        self.assertNotIn("api/", engine)

    def test_quiz2_details_cover_every_question(self) -> None:
        import re
        page = (ROOT / "static/tools/quiz2.html").read_text(encoding="utf-8")
        ids = set(re.findall(r"\{\s*id:\s*(\d+),", page))
        details = json.loads((ROOT / "static/tools/details/quiz2.json").read_text(encoding="utf-8"))
        self.assertEqual(set(details), ids)
        for page_name in ("quiz2.html", "quiz3.html"):
            html_text = (ROOT / "static/tools" / page_name).read_text(encoding="utf-8")
            self.assertIn('fetch("details/quiz2.json")', html_text)


if __name__ == "__main__":
    unittest.main()
