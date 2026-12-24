"""自律作業を止める・再開する合図（scripts/jiritsu.py と /jiritsu）を確かめる（2026-12-25）。"""
from __future__ import annotations

import importlib.util
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IDLE = ROOT / "docs/ai-idle-work"
spec = importlib.util.spec_from_file_location("jiritsu", ROOT / "scripts/jiritsu.py")
jiritsu = importlib.util.module_from_spec(spec)
spec.loader.exec_module(jiritsu)
NOW = datetime(2026, 12, 25, 1, 30)


class JiritsuTest(unittest.TestCase):
    def setUp(self) -> None:
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "state.json"

    def run_at(self, *argv: str, now: datetime = NOW, session: str | None = None) -> str:
        return jiritsu.run(list(argv), now, self.path, session)

    def test_stop_and_restart_keep_the_deadline(self) -> None:
        self.assertTrue(self.run_at("check").startswith("PAUSED"))
        self.run_at("start", "12/26", "12:00")
        self.assertTrue(self.run_at("check").startswith("RUN 期限 2026-12-26 12:00"))
        self.run_at("stop")
        self.assertTrue(self.run_at("check").startswith("PAUSED"))
        self.assertIn("停止中", self.run_at())
        self.run_at("start")
        self.assertTrue(self.run_at("check").startswith("RUN 期限 2026-12-26 12:00"))
        self.assertEqual([e["state"] for e in jiritsu.load(self.path)["history"]], ["running", "paused", "running"])

    def test_only_the_last_started_session_runs(self) -> None:
        """ターミナルで止めてすぐ別のセッションで再開しても、前のセッションに残った予約が一緒に動かない。"""
        self.run_at("start", "12/26", "12:00", session="aaaa")
        self.assertTrue(self.run_at("check", session="aaaa").startswith("RUN"))
        self.run_at("stop")
        self.run_at("start", session="bbbb")
        self.assertTrue(self.run_at("check", session="aaaa").startswith("OTHER"))
        self.assertTrue(self.run_at("check", session="bbbb").startswith("RUN"))
        self.run_at("stop", session="aaaa")
        self.assertTrue(self.run_at("check", session="bbbb").startswith("PAUSED"))
        self.run_at("start")  # ターミナルで合図だけを戻したとき、担当は変わらない
        self.assertTrue(self.run_at("check", session="bbbb").startswith("RUN"))
        self.assertTrue(self.run_at("check", session="aaaa").startswith("OTHER"))

    def test_broken_state_file_is_reported(self) -> None:
        self.path.write_text("{", encoding="utf-8")
        with self.assertRaises(jiritsu.Problem):
            self.run_at("check")

    def test_after_the_deadline_a_new_one_is_needed(self) -> None:
        self.run_at("start", "17:00")
        later = datetime(2026, 12, 26, 9, 0)
        self.assertTrue(self.run_at("check", now=later).startswith("EXPIRED"))
        self.run_at("stop", now=later)
        with self.assertRaises(jiritsu.Problem):
            self.run_at("start", now=later)
        self.assertTrue(self.run_at("check", now=later).startswith("PAUSED"))

    def test_deadline_forms(self) -> None:
        for text, want in (("2026-12-31 12:00", (2026, 12, 31, 12, 0)), ("12/31 12:00", (2026, 12, 31, 12, 0)),
                           ("12/31 12:00まで", (2026, 12, 31, 12, 0)), ("1/5 9:00", (2027, 1, 5, 9, 0)),
                           ("17:00", (2026, 12, 25, 17, 0)), ("1:00", (2026, 12, 26, 1, 0))):
            self.assertEqual(jiritsu.parse_deadline(text, NOW), datetime(*want), text)
        for text in ("あした", "2026-12-24 12:00", "2027-02-01 12:00", "13/40 12:00", "25:00"):
            with self.assertRaises(jiritsu.Problem, msg=text):
                jiritsu.parse_deadline(text, NOW)

    def test_state_file_is_outside_the_repository(self) -> None:
        self.assertFalse(jiritsu.STATE.is_relative_to(ROOT))

    def test_prompt_and_skill_point_to_what_exists(self) -> None:
        run = (IDLE / "RUN.md").read_text(encoding="utf-8")
        skill = (IDLE / "jiritsu-skill/SKILL.md").read_text(encoding="utf-8")
        self.assertIn("docs/ai-idle-work/RUN.md", jiritsu.PROMPT)
        self.assertIn("\n## 期限が来たとき\n", run)
        name = jiritsu.PROMPT.split("】")[0].lstrip("【").split(" ")[0]
        for text in (run, skill):  # CronList で探す名前が、予約の文面と同じ
            self.assertIn(name, text)
        self.assertTrue(skill.startswith("---\nname: jiritsu\n"))
        self.assertIn("\ndisable-model-invocation: true\n", skill)
        for word in ("RUN", "PAUSED", "OTHER", "EXPIRED"):
            self.assertIn(word, jiritsu.PROMPT)
            self.assertIn(word, run)


if __name__ == "__main__":
    unittest.main()
