"""scripts/check_card_sync.py の単体テストと、本番データにエラーが0件であることの確認。"""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import check_card_sync  # noqa: E402


class CheckCardSyncTest(unittest.TestCase):
    def test_real_repo_has_no_sync_errors(self) -> None:
        """本番リポジトリ全体で analysis.json の参照切れ・⑥の記法漏れ・必須補助ファイル欠落が無いこと。"""
        ctx = check_card_sync.load_context()
        result = check_card_sync.inspect_all(ctx)
        self.assertEqual(result["errors"], [], f"同期エラーが見つかりました: {result['errors']}")

    def test_detects_missing_and_warnings_on_fixture(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "content").mkdir()
            (root / "static" / "assets").mkdir(parents=True)
            (root / "static" / "gyosei-map").mkdir(parents=True)
            (root / "static" / "memorize-map").mkdir(parents=True)
            (root / "static" / "exam-analysis-2026").mkdir(parents=True)
            (root / "scripts" / "card_video").mkdir(parents=True)
            (root / "scripts" / "question_slots").mkdir(parents=True)

            cards = {
                "items": [
                    {
                        "id": "gyo-test-case-001",
                        "subjectId": "administrative-law",
                        "topic": "行政事件訴訟法",
                        "subtopic": "処分性のテスト",
                        "correct": False,
                        "frequency": {"label": "頻出", "occurrences": 6},
                        "correction": "本文で財務省「ファイナンス」に言及。",
                        "legalBasis": ["行政事件訴訟法3条"],
                        "crossFieldComparisons": [
                            {"title": "比較", "explanation": "__記法漏れ__", "memoryCue": "メモ"}
                        ],
                        "sourceRefs": [
                            {"rawId": "goukakudojyo:1", "choiceNumber": "2", "relationship": "provider-explanation-primary"},
                            {"rawId": "official-r1-q1", "choiceNumber": 5, "relationship": "direct-topic"},
                        ],
                        "relatedPastQuestions": [
                            {"choiceId": "exam2026:q8:choice:1", "role": "rule"},
                            {"choiceId": "goukakudojyo:1:choice:3", "relation": "same_topic", "role": "rule"},
                        ],
                    }
                ]
            }
            (root / "content" / "explanation_cards.json").write_text(
                json.dumps(cards, ensure_ascii=False), encoding="utf-8"
            )
            (root / "static" / "assets" / "card-hitokoto.json").write_text(
                json.dumps({"cards": {"orphan-card-001": "孤児"}}, ensure_ascii=False), encoding="utf-8"
            )
            (root / "static" / "assets" / "card-hints.json").write_text(
                json.dumps({"cards": {}}, ensure_ascii=False), encoding="utf-8"
            )
            (root / "static" / "assets" / "card-a-role.json").write_text(
                json.dumps({"cards": {}}, ensure_ascii=False), encoding="utf-8"
            )
            (root / "static" / "assets" / "related-spots.json").write_text(
                json.dumps({"spots": {}}, ensure_ascii=False), encoding="utf-8"
            )
            (root / "static" / "app.js").write_text(
                'const MEMORIZE_ONLY_CARD_IDS = new Set([]);\n', encoding="utf-8"
            )
            (root / "static" / "gyosei-map" / "content.md").write_text("# map\n", encoding="utf-8")
            (root / "static" / "memorize-map" / "content.md").write_text("# mem\n", encoding="utf-8")
            (root / "scripts" / "card_video" / "episodes.json").write_text(
                json.dumps({"episodes": []}, ensure_ascii=False), encoding="utf-8"
            )
            (root / "scripts" / "question_slots" / "cards_by_slot.json").write_text(
                json.dumps({}, ensure_ascii=False), encoding="utf-8"
            )
            (root / "static" / "exam-analysis-2026" / "analysis.json").write_text(
                json.dumps(
                    {
                        "questions": [
                            {
                                "q": 1,
                                "cardOnly": {"cards": ["missing-card-999"]},
                                "figures": [{"card": "gyo-test-case-001", "src": "assets/card-figures/no-such.svg"}],
                            }
                        ]
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )

            # 練習の問は、肢1に前のカードの結びが残り、肢2に今のカードが無い。肢3（近い論点）・肢4（結びなし）・肢5（official の出典）は合っている
            (root / "static" / "exam-practice").mkdir(parents=True)
            (root / "static" / "exam-practice" / "sets.json").write_text(
                json.dumps(
                    {
                        "sets": [
                            {
                                "questions": [
                                    {
                                        "questionId": "goukakudojyo:1",
                                        "exam": "令和元年問1",
                                        "notes": {"1": "× a", "2": "× b", "3": "○ c", "4": "× d", "5": "× e"},
                                        "links": {"1": ["gyo-old-case-001"], "5": ["gyo-test-case-001"]},
                                        "near": {"3": ["gyo-test-case-001"]},
                                    }
                                ]
                            }
                        ]
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )

            ctx = check_card_sync.load_context(root=root, private_root=root / "no-private")
            result = check_card_sync.inspect_all(ctx)

            error_checks = {e["check"] for e in result["errors"]}
            self.assertIn("hitokoto", error_checks)
            self.assertIn("card_hints_break", error_checks)
            self.assertIn("subject_map", error_checks)
            self.assertIn("memorize_map", error_checks)
            self.assertIn("video_episodes", error_checks)
            self.assertIn("comparison_markup", error_checks)
            self.assertIn("analysis_card_id", error_checks)
            self.assertIn("analysis_figure_src", error_checks)
            self.assertIn("orphan_id", error_checks)

            warn_checks = {w["check"] for w in result["warnings"]}
            self.assertIn("cards_by_slot", warn_checks)
            self.assertIn("finance_article_url", warn_checks)
            self.assertIn("card_a_role_candidate", warn_checks)
            self.assertIn("exam2026_rpq_note", warn_checks)
            self.assertIn("memorize_only_candidate", warn_checks)
            stale = {w["target"] for w in result["warnings"] if w["check"] == "exam_practice_links"}
            self.assertEqual(stale, {"令和元年問1肢1", "令和元年問1肢2"})

            single = check_card_sync.inspect_single_card(ctx, "gyo-test-case-001")
            self.assertTrue(single["exists"])
            statuses = {label: status for status, label, _ in single["rows"]}
            self.assertEqual(statuses["ひとこと (card-hitokoto)"], "MISS")
            self.assertEqual(statuses["⑥の装飾記法チェック"], "MISS")
            self.assertEqual(statuses["本試験形式の練習 (sets.json)"], "WARN")


if __name__ == "__main__":
    unittest.main()
