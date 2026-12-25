from __future__ import annotations

import json
import re
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


class StaticUiContractTest(unittest.TestCase):
    def test_initial_load_does_not_require_question_or_audit_sections(self) -> None:
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        start = source.index("  async function init()")
        end = source.index("  function ingestInitialData", start)
        initial_loader = source[start:end]

        self.assertIn('fetchJson(API + "/overview")', initial_loader)
        self.assertIn('fetchJson(API + "/learning-analysis")', initial_loader)
        self.assertIn("fetchAllCardPages()", initial_loader)
        self.assertNotIn('API + "/questions', initial_loader)
        self.assertNotIn('API + "/claude-reviews', initial_loader)
        self.assertNotIn('API + "/similarities', initial_loader)

    def test_asset_versions_and_dynamic_tab_counts_stay_in_sync(self) -> None:
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
        match = re.search(r'const APP_VERSION = "([^"]+)"', source)
        self.assertIsNotNone(match)
        version = match.group(1)

        self.assertIn(f"app.js?v={version}", html)
        self.assertIn(f"styles.css?v={version}", html)
        for element_id in (
            "quiz-tab-count",
            "written-tab-count",
            "claude-tab-count",
            "similarity-tab-count",
        ):
            self.assertIn(f'id="{element_id}"', html)
        self.assertNotIn("選択式210問", html)

    def test_weakness_view_uses_the_shared_study_engine(self) -> None:
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        html = (ROOT / "static" / "index.html").read_text(encoding="utf-8")

        self.assertIn('id="study-view"', html)
        self.assertIn('id="study-card-correct-count"', html)
        self.assertIn('id="study-card-incorrect-count"', html)
        self.assertIn('<option value="weakness">苦手・要観察</option>', html)
        self.assertIn('fetchJson(API + "/learning-analysis")', source)
        self.assertIn("state.weaknessTargets.has(studyCardId(item))", source)
        self.assertEqual(source.count('postJson(API + "/card-attempts"'), 1)

    def test_all_scope_intentionally_includes_certain_cards(self) -> None:
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        start = source.index("  function studyScopePool(cards)")
        end = source.index("  function queueCardAttempt", start)
        scope_pool = source[start:end]

        self.assertIn(
            'if (scope === "graduated") return cards.filter(isStudyGraduated);',
            scope_pool,
        )
        self.assertIn(
            'if (scope === "all") return cards;',
            scope_pool,
        )
        self.assertIn(
            "return cards.filter((item) => !isStudyGraduated(item));",
            scope_pool,
        )
        self.assertNotIn('scope === "all") return cards.filter', scope_pool)

    def test_card_id_deep_link_accepts_only_an_existing_card(self) -> None:
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        cards = json.loads(
            (ROOT / "content" / "explanation_cards.json").read_text(encoding="utf-8")
        )["items"]
        existing_id = cards[0]["id"]
        missing_id = "card-that-does-not-exist"
        self.assertNotIn(missing_id, {card["id"] for card in cards})

        start = source.index("  function requestedStudyCardId(search)")
        end = source.index("\n  function openRequestedStudyCard", start)
        helper = source[start:end]
        script = f"""
const state = {{ studyById: new Map([[{json.dumps(existing_id)}, {{}}]]) }};
{helper}
const checks = [
  requestedStudyCardId("?cardId=" + encodeURIComponent({json.dumps(existing_id)})) === {json.dumps(existing_id)},
  requestedStudyCardId("?cardId=" + encodeURIComponent({json.dumps(missing_id)})) === null,
  requestedStudyCardId("?cardId=" + "a".repeat(129)) === null,
  requestedStudyCardId("") === null,
];
if (!checks.every(Boolean)) process.exit(1);
"""
        completed = subprocess.run(
            ["/opt/homebrew/bin/node", "-e", script],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertIn(
            "studyReady && openRequestedStudyCard(location.search)",
            source,
        )


    def test_past_exam_pending_sync_quarantines_4xx_instead_of_blocking(self) -> None:
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        start = source.index("  async function syncPendingAttempts()")
        end = source.index("  function quarantinePendingAttempt", start)
        sync = source[start:end]

        # 4xx（408・429を除く）は隔離して次の1件へ進み、通信断・5xx は break で次回に回す。
        self.assertIn("isPermanentCardAttemptError(error)", sync)
        self.assertIn("quarantinePendingAttempt(payload", sync)
        self.assertLess(sync.index("continue;"), sync.index("break;"))
        self.assertIn("break;", sync)
        self.assertIn('const PENDING_FAILED_PREFIX = "gyousei_production_pending_failed_v1:"', source)
        # 古い保留を黙って捨てる切り詰めをしない。
        self.assertNotIn(".slice(-100)", source[source.index("  function loadPendingAttempts()"):source.index("  function queuePendingAttempt")])

    def test_past_exam_pending_sync_behaviour_in_node(self) -> None:
        """実際に動かして確かめる：4xx の1件は隔離して後ろを送り、通信断はそこで止めて残す。"""
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        start = source.index("  function loadPendingAttempts()")
        end = source.index("  function normalizeProgress(raw)", start)
        helpers = source[start:end]
        start = source.index("  function isPermanentCardAttemptError(error)")
        permanent = source[start:source.index("\n  }\n", start) + 5]
        script = f"""
const store = new Map();
const localStorage = {{
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => {{ store.set(k, String(v)); }},
  removeItem: (k) => {{ store.delete(k); }},
  key: (i) => [...store.keys()][i] ?? null,
  get length() {{ return store.size; }},
}};
const navigator = {{ onLine: true }};
const API = "api";
const PENDING_ATTEMPTS_KEY = "pending";
const PENDING_FAILED_PREFIX = "failed:";
const console = {{ warn() {{}} }};
const normalizeProgress = (raw) => raw;
const sent = [];
async function postJson(url, payload) {{
  if (payload.eventId === "e2") {{ const e = new Error("conflict"); e.status = 409; e.payload = {{ error: "conflict" }}; throw e; }}
  if (payload.eventId === "e4") throw new TypeError("network down");
  sent.push(payload.eventId);
  return {{}};
}}
const state = {{ pendingAttempts: ["e1", "e2", "e3", "e4", "e5"].map((eventId) => ({{ eventId }})), progress: null }};
{permanent}
{helpers}
(async () => {{
  await syncPendingAttempts();
  const left = state.pendingAttempts.map((item) => item.eventId).join(",");
  const stored = JSON.parse(localStorage.getItem("pending")).map((item) => item.eventId).join(",");
  const quarantined = JSON.parse(localStorage.getItem("failed:e2") || "null");
  const ok = sent.join(",") === "e1,e3"
    && left === "e4,e5" && stored === "e4,e5"
    && quarantined && quarantined.attempt.eventId === "e2" && quarantined.reason === "API 409"
    && countPendingFailedAttempts() === 1;
  if (!ok) {{ process.stderr.write(JSON.stringify({{ sent, left, stored, quarantined }})); process.exit(1); }}
}})();
"""
        completed = subprocess.run(
            ["/opt/homebrew/bin/node", "-e", script],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)

    def test_answers_are_kept_while_the_api_is_down(self) -> None:
        """APIが止まっている間は、nginx がJSONでない404を返す。回答を退けず、残して送り直す。"""
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        start = source.index("  function isPermanentCardAttemptError(error)")
        permanent = source[start:source.index("\n  }\n", start) + 5]
        script = permanent + """
const cases = [
  [{ status: 404, payload: null }, false],
  [{ status: 400, payload: { error: "invalid" } }, true],
  [{ status: 429, payload: { error: "busy" } }, false],
  [{ status: 500, payload: { error: "internal server error" } }, false],
  [new TypeError("network down"), false],
];
const wrong = cases.filter(([error, expected]) => isPermanentCardAttemptError(error) !== expected);
if (wrong.length) { process.stderr.write(JSON.stringify(wrong)); process.exit(1); }
"""
        completed = subprocess.run(
            ["/opt/homebrew/bin/node", "-e", script],
            check=False,
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 0, completed.stderr)


if __name__ == "__main__":
    unittest.main()
