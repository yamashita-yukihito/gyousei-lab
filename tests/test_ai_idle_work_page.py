"""自律作業まとめページ（static/ai-idle-work/）と生成スクリプトのテスト。"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_idle_work_report as builder  # noqa: E402


class AiIdleWorkReportTest(unittest.TestCase):
    def test_parse_log_extracts_sessions_changes_and_questions_with_stable_ids(self) -> None:
        sample = """# 記録
---
## 2026-12-10（Opus 5.5・Claude Code）1回目
- 開始時の状態：clean。
- やったこと：
  - **A1 古い表示の直し**（コミット 1234abc）：`architecture.html` をAPI連動にした。
- 確かめたこと：全テスト成功。
- 見つからなかったこと：なし。
- 利用者に聞きたいこと：
  - **`score-plan.html` の扱い**。案(a)記録として残す／案(b)来年向けに直す。
- 次の回はここから：A2。

## 2026-12-10〜11（Gemini 4 Neon・Antigravity）2回目
- 開始時の状態：clean。
- やったこと：
  - **B2 退避ファイルの整理案**（コミット def5678）：`PROPOSAL_sample.md` と `score-plan-2027.html` を作成した。
- 確かめたこと：確認済み。
- 利用者に聞きたいこと：なし（前回と同じ）。
- 次の回はここから：A4。
"""
        sessions, questions = builder.parse_log(sample)
        self.assertEqual(len(sessions), 2)
        # 新しい回が先頭（日付範囲の見出しも取りこぼさない）
        self.assertEqual(sessions[0]["date"], "2026-12-10〜11")
        self.assertEqual(sessions[0]["title"], "2回目")
        self.assertEqual(sessions[1]["title"], "1回目")
        self.assertEqual(sessions[1]["changes"][0]["taskTags"], ["A1"])
        self.assertEqual(sessions[1]["changes"][0]["commits"], ["1234abc"])
        self.assertEqual(sessions[1]["changes"][0]["links"][0]["href"], "../architecture.html")
        self.assertEqual(sessions[0]["changes"][0]["proposals"], ["PROPOSAL_sample.md"])
        self.assertEqual(sessions[0]["changes"][0]["links"][0]["href"], "../score-plan-2027.html")
        # 「なし（前回と同じ）」は質問として拾わない
        self.assertEqual(len(questions), 1)
        self.assertIn("score-plan.html", questions[0]["title"])
        self.assertEqual(questions[0]["links"][0]["href"], "../score-plan.html")

        # 同じ見出しなら何回生成してもIDが変わらないこと
        sessions2, questions2 = builder.parse_log(sample)
        self.assertEqual(sessions[0]["changes"][0]["id"], sessions2[0]["changes"][0]["id"])
        self.assertEqual(questions[0]["id"], questions2[0]["id"])

    def test_parse_tasks_and_proposals(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            (d / "PROPOSAL_demo.md").write_text(
                "# 提案 B2：サンプル\n\n## 1. 現状\n\n合計10本ある。\n\n## 2. 案\n\n### 案A：おすすめ\n- 5本残す\n",
                encoding="utf-8",
            )
            props = builder.parse_proposals(d)
            self.assertIn("PROPOSAL_demo.md", props)
            self.assertEqual(props["PROPOSAL_demo.md"]["summary"], "合計10本ある。")
            self.assertEqual(len(props["PROPOSAL_demo.md"]["options"]), 1)

        tasks_md = """## A. AIだけで完了できる
### A1. 古い表示【一部済 2026-12-10】
### A2. 小さな残り【済 2026-12-10】
### A4. 教材点検【T2 作業中 Opus 5.5 2026-12-10 19:20】
## B. 案まで作って選ぶ
- **B2. 退避ファイル**【案作成済 2026-12-10：`PROPOSAL_demo.md`】：説明
"""
        tasks = builder.parse_tasks(tasks_md)
        by_code = {t["code"]: t for t in tasks}
        self.assertEqual(by_code["A1"]["status"], "一部済")
        self.assertEqual(by_code["A2"]["status"], "済")
        self.assertEqual(by_code["A4"]["status"], "作業中")
        self.assertEqual(by_code["B2"]["status"], "案作成済")

    def test_static_page_assets_and_report_schema(self) -> None:
        page_dir = ROOT / "static" / "ai-idle-work"
        index_html = (page_dir / "index.html").read_text(encoding="utf-8")
        app_js = page_dir / "app.js"
        report = json.loads((page_dir / "report.json").read_text(encoding="utf-8"))

        self.assertEqual(report["schemaVersion"], "gyousei-ai-idle-work-report@1")
        self.assertGreaterEqual(len(report["sessions"]), 1)
        self.assertGreaterEqual(len(report["questions"]), 1)
        self.assertIn("app.js?v=", index_html)
        self.assertIn('href="ai-idle-work/"', (ROOT / "static" / "index.html").read_text(encoding="utf-8"))
        self.assertIn('href="ai-idle-work/"', (ROOT / "static" / "architecture.html").read_text(encoding="utf-8"))

        check = subprocess.run(
            ["/opt/homebrew/bin/node", "--check", str(app_js)],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(check.returncode, 0, check.stderr)


if __name__ == "__main__":
    unittest.main()
