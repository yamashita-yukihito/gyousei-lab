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
        self.assertEqual(sessions[0]["date"], "2026-12-10〜11")
        self.assertEqual(sessions[0]["title"], "2回目")
        self.assertEqual(sessions[1]["title"], "1回目")
        self.assertEqual(sessions[1]["changes"][0]["taskTags"], ["A1"])
        self.assertEqual(sessions[1]["changes"][0]["commits"], ["1234abc"])
        self.assertEqual(sessions[1]["changes"][0]["links"][0]["href"], "../architecture.html")
        self.assertEqual(sessions[0]["changes"][0]["proposals"], ["PROPOSAL_sample.md"])
        self.assertEqual(sessions[0]["changes"][0]["links"][0]["href"], "../score-plan-2027.html")
        self.assertEqual(len(questions), 1)
        self.assertIn("score-plan.html", questions[0]["title"])
        self.assertEqual(questions[0]["links"][0]["href"], "../score-plan.html")

        # 同じ見出しなら何回生成してもIDが変わらないこと
        sessions2, questions2 = builder.parse_log(sample)
        self.assertEqual(sessions[0]["changes"][0]["id"], sessions2[0]["changes"][0]["id"])
        self.assertEqual(questions[0]["id"], questions2[0]["id"])

    def test_apply_digest_curates_and_does_not_promote_log_bullets(self) -> None:
        # 2026-12-12に作り直した。LOG の「やったこと」の箇条書きは、もう「確認してほしいこと」へ自動では上げない
        sample = """# 記録
---
## 2026-12-10（Opus 5.5・Claude Code）1回目
- やったこと：
  - **A1 古い表示**（1234abc）：説明A。
  - **雑用**：裏方の整備。
- 利用者に聞きたいこと：
  - **古い質問**：決めたいこと。

## 2026-12-12（Opus 5.5・Claude Code）新しい回
- やったこと：
  - **A4 残り134枚を点検**（fedcba9）：憲法・商法など134枚を点検して5か所直した。○×の変更は0件だった。
- 利用者に聞きたいこと：
  - **新しい質問**：判断してほしい内容がある。詳しい経緯はここに続く。
"""
        sessions, questions = builder.parse_log(sample)
        old_q_id = questions[0]["id"]

        digest = {
            "resolvedQuestions": {
                old_q_id: {"group": "g1", "title": "古い質問", "decision": "決定済み", "decidedAt": "2026-12-11"}
            },
            "highlights": [
                {"id": "h:a1", "date": "2026-12-10", "title": "古い表示を直した", "summary": "1行の要約。", "links": []}
            ],
        }
        open_q, resolved_q, highlights, minors = builder.apply_digest(sessions, questions, digest)

        # 古い質問は回答済みへ、新しい質問は自動で openQuestions へ
        self.assertEqual(len(resolved_q), 1)
        self.assertEqual(resolved_q[0]["decision"], "決定済み")
        self.assertEqual(len(open_q), 1)
        self.assertEqual(open_q[0]["title"], "新しい質問")

        # 箇条書き（A1・雑用・A4）は上がらず、digest で選んだものだけが残る
        self.assertEqual([h["id"] for h in highlights], ["h:a1"])
        self.assertEqual(minors, [])

    def test_only_marked_items_and_daily_card_rollups_become_highlights(self) -> None:
        # 利用者の依頼（2026-12-12）：確認しなくていいことは入れない。印の無い20行は出さず、
        # 「確認してほしいこと：」の欄と、その日に足したカードのまとめ（日ごとに1件）だけを出す
        plain = "\n".join(f"  - 作業の細かい記録{i}。テストは成功した。" for i in range(20))
        sample = f"""# 記録
---
## 2026-12-11（Opus 5.5・Claude Code）1回目
- やったこと：
  - カード `gyo-act-sample-a-001` を足した（1枚目）。
{plain}
- 確認してほしいこと：カード `gyo-act-sample-a-001` を足した。
- 利用者に聞きたいこと：なし。

## 2026-12-12（Opus 5.5・Claude Code）2回目
- やったこと：
  - カード `gyo-act-sample-b-001` を足した（2枚目）。
  - カード `gyo-act-sample-c-001` を足した（3枚目）。
  - カード `gyo-act-gone-001` を足した（あとで取り下げた）。
{plain}
- 確認してほしいこと：
  - **前に覚えた数字が変わった**：`gyo-act-sample-z-001` の期間を「2週間」から「3週間」へ直した。
  - **AIが決めたこと**：この論点はカードにしなかった。
- 利用者に聞きたいこと：なし。
"""
        sessions, questions = builder.parse_log(sample)
        self.assertEqual(questions, [])
        self.assertEqual(sessions[0]["addedCards"], ["gyo-act-sample-b-001", "gyo-act-sample-c-001", "gyo-act-gone-001"])
        known = {"gyo-act-sample-a-001", "gyo-act-sample-b-001", "gyo-act-sample-c-001", "gyo-act-sample-z-001"}
        _open_q, _resolved_q, highlights, _minors = builder.apply_digest(sessions, questions, {}, known)

        titles = [h["title"] for h in highlights]
        self.assertEqual(len(highlights), 4, titles)
        self.assertIn("前に覚えた数字が変わった", titles)
        self.assertIn("AIが決めたこと", titles)
        marked = next(h for h in highlights if h["title"] == "前に覚えた数字が変わった")
        self.assertEqual(marked["links"][-1]["href"], "../?cardIds=gyo-act-sample-z-001#study")
        rollups = [h for h in highlights if h["id"].startswith("cards:")]
        self.assertEqual([h["title"] for h in rollups], ["AIが足したカード 2枚", "AIが足したカード 1枚"])
        # 取り下げてもう無いカードはまとめに入れない。新しい順に並べる
        self.assertEqual(rollups[0]["cardIds"], ["gyo-act-sample-c-001", "gyo-act-sample-b-001"])
        self.assertEqual(rollups[0]["links"][0]["href"], "../?cardIds=gyo-act-sample-c-001,gyo-act-sample-b-001#study")
        self.assertFalse(any("作業の細かい記録" in t for t in titles))
        # 「確認してほしいこと：カード `ID` を足した。」だけの欄は、日ごとのまとめにだけ入り、別の項目にならない
        self.assertFalse(any(h["id"].startswith("k:") and "gyo-act-sample-a-001" in h["title"] for h in highlights), titles)
        self.assertEqual(rollups[1]["cardIds"], ["gyo-act-sample-a-001"])

        # 同じ日にカードが増えても、まとめは同じ1件（id は日付だけ）。増えた分は画面が「新しく N枚」として出す
        more = sample.replace("  - カード `gyo-act-gone-001` を足した", "  - カード `gyo-act-sample-d-001` を足した")
        sessions2, _ = builder.parse_log(more)
        _o, _r, highlights2, _m = builder.apply_digest(sessions2, [], {}, known | {"gyo-act-sample-d-001"})
        rollups2 = [h for h in highlights2 if h["id"].startswith("cards:")]
        self.assertEqual([h["id"] for h in rollups2], ["cards:2026-12-12", "cards:2026-12-11"])
        self.assertEqual(rollups2[0]["cardIds"][0], "gyo-act-sample-d-001")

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
- **B2. 退避ファイル**【済 2026-12-11：案B実行】：説明
"""
        tasks = builder.parse_tasks(tasks_md)
        by_code = {t["code"]: t for t in tasks}
        self.assertEqual(by_code["A1"]["status"], "一部済")
        self.assertEqual(by_code["A2"]["status"], "済")
        self.assertEqual(by_code["A4"]["status"], "作業中")
        self.assertEqual(by_code["B2"]["status"], "済")

    def test_static_page_assets_and_report_schema(self) -> None:
        page_dir = ROOT / "static" / "ai-idle-work"
        index_html = (page_dir / "index.html").read_text(encoding="utf-8")
        app_js = page_dir / "app.js"
        report = json.loads((page_dir / "report.json").read_text(encoding="utf-8"))

        self.assertEqual(report["schemaVersion"], "gyousei-ai-idle-work-report@3")
        self.assertGreaterEqual(len(report["highlights"]), 1)
        self.assertIn("openQuestions", report)
        self.assertIn("resolvedQuestions", report)
        self.assertIn("minorChanges", report)
        self.assertIn("app.js?v=", index_html)
        self.assertIn('id="sessions-list"', index_html)
        self.assertIn('id="read-box"', index_html)
        # LOG の箇条書き（c:）が「確認してほしいこと」へ自動で上がる形に戻っていないこと（2026-12-12に利用者の依頼で作り直した）
        bad = [h["id"] for h in report["highlights"] if not h["id"].startswith(("h:", "k:", "cards:"))]
        self.assertEqual(bad, [])
        # 質問に付けたスクショが実在すること
        for q in report["openQuestions"]:
            for group in q.get("gallery", []):
                for img in group["images"]:
                    self.assertTrue((page_dir / img["src"]).is_file(), img["src"])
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
