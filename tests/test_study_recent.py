"""学習画面の絞り込み「最近解いたカード」の決まりを固定する（2026-11-06に利用者が依頼）。

寝る前に、その日に解いたカードを見直すためのもの。直近◯時間（既定24、数字で変えられる）に
1回でも回答したカードを出す。卒業済みを外すかは出題範囲で選ぶ。
"""
import re
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
APP = (REPO / "static" / "app.js").read_text(encoding="utf-8")
HTML = (REPO / "static" / "index.html").read_text(encoding="utf-8")


class StudyRecentTest(unittest.TestCase):
    def test_controls_exist_with_default_24_hours(self):
        self.assertIn('<select id="study-recent"><option value="off">使わない</option>', HTML)
        self.assertRegex(HTML, r'<input id="study-recent-hours" type="number" min="1"[^>]*value="24"')
        self.assertIn('id="study-clear-recent"', HTML)
        self.assertIn("const STUDY_RECENT_DEFAULT_HOURS = 24;", APP)

    def test_filter_is_applied_to_the_card_pool(self):
        self.assertIn("matchesStudyRecent(item, recentSince) &&", APP)
        body = APP[APP.index("function cardAnsweredSince"):]
        body = body[:body.index("}")]
        self.assertIn("lastAnsweredAt", body)

    def test_scope_still_applies(self):
        # 出題範囲と重ねる（2026-11-06に利用者が依頼）。おまかせなら卒業済みを外し、全問題なら全部出す。
        body = APP[APP.index("function studyScopePool"):]
        body = body[:body.index("\n  }\n")]
        self.assertNotIn("studyRecentOn", body)
        self.assertIn("weakness || picked;", APP)
        self.assertIn("disabled = studyEasyOn() || studyRecentOn();", APP)

    def test_mode_off_on_reload_but_hours_remembered(self):
        self.assertLess(APP.index('$("study-recent").value = "off";'), APP.index('$("study-recent").addEventListener'))
        self.assertNotRegex(APP, r"setItem\([^)]*study-recent\"|setItem\(STUDY_RECENT_KEY")
        self.assertIn("localStorage.setItem(STUDY_RECENT_HOURS_KEY", APP)

    def test_not_combined_with_today_queue(self):
        body = APP[APP.index("function onStudyRecentChanged"):]
        body = body[:body.index("\n  }\n")]
        self.assertIn('$("study-scope").value = "review"', body)
        self.assertIn("reloadStudyAfterFilterChange()", body)

    def test_related_card_link_clears_the_filter(self):
        body = APP[APP.index("function openRelatedStudyCard"):]
        self.assertLess(body.index('$("study-recent").value = "off"'), body.index("refreshStudyPool"))

    def test_versions_match(self):
        version = re.search(r'const APP_VERSION = "([^"]+)"', APP).group(1)
        self.assertIn(f"app.js?v={version}", HTML)
        self.assertIn(f"styles.css?v={version}", HTML)


if __name__ == "__main__":
    unittest.main()
