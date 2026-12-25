"""どのモデルがカードを足したかの記録と、観察ログの形の検査（2026-12-25 に利用者が依頼）。決まりは docs/rules/ai-authors.md。"""
from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import ai_authors  # noqa: E402


class AiAuthorsTest(unittest.TestCase):
    def test_every_new_card_has_its_author(self) -> None:
        self.assertEqual([], ai_authors.missing_cards(),
                         '足したカードの作成者を書く: scripts/ai_authors.py add <カードID> --model "モデル名と版" --via "経路"')

    def test_entries_are_usable_for_comparison(self) -> None:
        ledger = ai_authors.load_ledger()
        self.assertFalse(set(ledger["before"]) & set(ledger["cards"]))
        for card_id, entry in ledger["cards"].items():
            self.assertEqual({"date", "model", "via"}, set(entry), card_id)
            self.assertRegex(entry["date"], r"^\d{4}-\d{2}-\d{2}$")
            self.assertTrue(ai_authors.named(entry["model"]), card_id)
            self.assertIn(entry["via"], ai_authors.VIAS, card_id)

    def test_observation_log_uses_fixed_words(self) -> None:
        rows = ai_authors.observations()
        self.assertTrue(rows)
        for row in rows:
            self.assertRegex(row["日付"], r"^\d{4}-\d{2}-\d{2}$")
            self.assertTrue(ai_authors.named(row["モデル"]), row)
            self.assertIn(row["経路"], ai_authors.VIAS, row)
            self.assertIn(row["種別"], ai_authors.KINDS, row)
            self.assertIn(row["分類"], ai_authors.AREAS, row)
            self.assertTrue(row["内容"] and row["見つけた人・方法"], row)

    def test_commit_marks(self) -> None:
        good = {"models": ["Gemini 4 Neon"], "via": "agy"}
        self.assertEqual([], ai_authors.bad_commits([good]))
        for bad in ({"models": [], "via": "agy"}, {"models": ["Gemini"], "via": "agy"}, {"models": ["Gemini 4 Neon"], "via": ""}):
            self.assertEqual([bad], ai_authors.bad_commits([bad]))

    def test_rule_is_reachable_from_agents(self) -> None:
        agents = (ROOT / "AGENTS.md").read_text(encoding="utf-8")
        self.assertIn("docs/rules/ai-authors.md", agents)
        self.assertTrue(re.search(r"AI-Via", agents))


if __name__ == "__main__":
    unittest.main()
