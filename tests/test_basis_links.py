"""カードの③根拠資料のURLが、学習画面で全部リンクになることを確かめる（2026-12-25）。

画面は static/app.js の safeUrl に挙げた先だけをリンクにし、ほかの先は文字のまま出す。
国民審査のカードの2件（練馬区の審査結果）が、だれも気づかないまま文字になっていたので足した。
"""
from __future__ import annotations

import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NODE = shutil.which("node") or "/opt/homebrew/bin/node"


def linked(urls: list[str]) -> dict[str, bool]:
    """app.js の safeUrl をそのまま取り出して、URLごとにリンクになるかを返す。"""
    app = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
    start = app.index("  function safeUrl(value) {")
    body = app[start:app.index("\n  }\n", start) + 5]
    script = body + "\nconst urls = JSON.parse(require('fs').readFileSync(0, 'utf8'));"
    script += "\nconsole.log(JSON.stringify(Object.fromEntries(urls.map((u) => [u, Boolean(safeUrl(u))]))));"
    out = subprocess.run([NODE, "-e", script], input=json.dumps(urls), capture_output=True, text=True, check=True).stdout
    return json.loads(out)


class BasisLinksTest(unittest.TestCase):
    def test_every_basis_url_becomes_a_link(self) -> None:
        cards = json.loads((ROOT / "content" / "explanation_cards.json").read_text(encoding="utf-8"))["items"]
        where = {basis["url"]: card["id"] for card in cards for basis in card.get("legalBasis") or []}
        self.assertGreater(len(where), 100)
        plain = {where[url]: url for url, ok in linked(sorted(where)).items() if not ok}
        self.assertEqual(plain, {}, "③のURLがリンクにならない。static/app.js の safeUrl に足す")

    def test_egov_law_urls_have_the_base_date(self) -> None:
        """e-Gov の法令は、基準日を付けないと「いまの条文」が開き、ラベルの「2026年4月1日基準」とずれる（2026-12-30）。"""
        after = {  # 2026年5月21日からの条文・省令。基準日の時点にはまだ無い
            ("gyo-aps-hearing-notice-001", "https://laws.e-gov.go.jp/law/405AC0000000088"),
            ("gyo-aps-hearing-notice-001", "https://laws.e-gov.go.jp/law/507M60000008103"),
        }
        cards = json.loads((ROOT / "content" / "explanation_cards.json").read_text(encoding="utf-8"))["items"]
        bare = {
            (card["id"], basis["url"]) for card in cards for basis in card.get("legalBasis") or []
            if "laws.e-gov.go.jp/law/" in basis["url"] and "?occasion_date=20260401" not in basis["url"]
        }
        self.assertEqual(bare - after, set(), "③の e-Gov のURLに ?occasion_date=20260401 を付ける")

    def test_other_places_stay_plain(self) -> None:
        for url, ok in linked([
            "http://www.courts.go.jp/", "https://example.com/", "https://yuhikaku.com.example.com/",
            "https://city.nerima.tokyo.jp.example.com/", "javascript:alert(1)", "",
        ]).items():
            self.assertFalse(ok, url)


if __name__ == "__main__":
    unittest.main()
