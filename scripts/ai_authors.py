#!/opt/homebrew/bin/python3.12
"""どのモデルがやったかの記録（2026-12-25 に利用者が依頼）。決まりは docs/rules/ai-authors.md。

  ai_authors.py add <カードID>... --model "Gemini 4 Neon" --via agy   足したカードの作成者を content/card_authors.json に書く
  ai_authors.py check    記録の無いカードと、印の無いコミット（push 前）を探す。あれば終了コード1
  ai_authors.py stats    モデルごとのコミット数・足したカード数・観察ログの件数

記録は 2026-12-25 から。それより前のカードとコミットはさかのぼらない。
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
LEDGER = REPO / "content/card_authors.json"
CARDS = REPO / "content/explanation_cards.json"
NOTES = REPO / "docs/ai-idle-work/AI_TEAM_NOTES.md"
SINCE = "2026-12-25T16:24:00+09:00"  # ここから後のコミットに印が要る
VIAS = ("Claude Code", "agy", "Web版 Gemini", "そのほか")
KINDS = ("好プレー", "ミス")
AREAS = ("法律の中身", "数え方", "日本語", "決まりの読み落とし", "コード", "作業の手順")
LOG_HEAD = "| 日付 | モデル | 経路 | 種別 | 分類 | 内容 | 見つけた人・方法 | 学び |"


def load_ledger() -> dict:
    return json.loads(LEDGER.read_text(encoding="utf-8"))


def card_ids() -> list[str]:
    return [card["id"] for card in json.loads(CARDS.read_text(encoding="utf-8"))["items"]]


def named(model: str) -> bool:
    """「Gemini」だけでは後で比べられないので、版の数字まで要る。"""
    return bool(re.search(r"[A-Za-z]", model) and re.search(r"\d", model))


def missing_cards() -> list[str]:
    ledger = load_ledger()
    known = set(ledger["before"]) | set(ledger["cards"])
    return [card_id for card_id in card_ids() if card_id not in known]


def observations(text: str | None = None) -> list[dict]:
    """AI_TEAM_NOTES.md の 4.2 の表を読む。"""
    lines = (text if text is not None else NOTES.read_text(encoding="utf-8")).splitlines()
    keys = [cell.strip() for cell in LOG_HEAD.strip("|").split("|")]
    rows = []
    for line in lines[lines.index(LOG_HEAD) + 2:]:
        if not line.startswith("|"):
            break
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if len(cells) != len(keys):
            raise ValueError(f"列の数が合わない（{len(cells)}列）: {line[:80]}")
        rows.append(dict(zip(keys, cells)))
    return rows


def commits(*range_args: str) -> list[dict]:
    form = "%h%x1f%s%x1f%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)%x1f%(trailers:key=AI-Via,valueonly,separator=%x2C)%x1e"
    out = subprocess.run(["git", "-C", str(REPO), "log", f"--since={SINCE}", f"--format={form}", *range_args],
                         capture_output=True, text=True, check=True).stdout
    rows = []
    for block in out.split("\x1e"):
        if block.strip():
            commit, subject, authors, via = block.strip("\n").split("\x1f")
            models = [re.sub(r"\s*<[^>]*>", "", name).strip() for name in authors.split(",") if name.strip()]
            rows.append({"commit": commit, "subject": subject, "models": models, "via": via.strip()})
    return rows


def bad_commits(rows: list[dict]) -> list[dict]:
    return [row for row in rows if not row["via"] or not row["models"] or not all(map(named, row["models"]))]


def cmd_add(args: argparse.Namespace) -> int:
    if not named(args.model):
        print(f"モデル名に版の数字を入れてください（例：Claude Opus 5.6、Gemini 4 Neon）: {args.model}")
        return 1
    ledger, ids = load_ledger(), set(card_ids())
    for card_id in args.ids:
        if card_id not in ids or card_id in ledger["before"] or card_id in ledger["cards"]:
            print(f"書けません（カードが無い、または記録済み）: {card_id}")
            return 1
        ledger["cards"][card_id] = {"date": args.date, "model": args.model, "via": args.via}
    LEDGER.write_text(json.dumps(ledger, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(args.ids)}枚を {args.model}（{args.via}）で記録した")
    return 0


def cmd_check(_: argparse.Namespace) -> int:
    cards, unpushed = missing_cards(), bad_commits(commits("origin/main..HEAD"))
    pushed = bad_commits(commits("origin/main"))
    for card_id in cards:
        print(f"作成者の記録が無いカード: {card_id}")
    for row in unpushed:
        print(f"印の無いコミット（push 前。自分のコミットなら直す。利用者のコミットなら、そのままでよい）: {row['commit']} {row['subject'][:60]}")
    for row in pushed:
        print(f"参考：印の無いコミット（push 済み。書き換えない）: {row['commit']} {row['subject'][:60]}")
    print(f"カード {len(cards)}件・push 前のコミット {len(unpushed)}件")
    return 1 if cards or unpushed else 0


def cmd_stats(_: argparse.Namespace) -> int:
    done, cards = Counter(), Counter(f"{e['model']}（{e['via']}）" for e in load_ledger()["cards"].values())
    for row in commits():
        for model in row["models"] or ["名前なし"]:
            done[f"{model}（{row['via'] or '経路なし'}）"] += 1
    print("この日からの記録:", SINCE[:10])
    for name in sorted(set(done) | set(cards)):
        print(f"- {name}: コミット {done[name]}・足したカード {cards[name]}")
    seen: dict[str, Counter] = defaultdict(Counter)
    for row in observations():
        seen[row["モデル"]][f"{row['種別']}／{row['分類']}"] += 1
    print("観察ログ（件数は点検の回数にも左右される。多い少ないだけで優劣を決めない）:")
    for model, counts in seen.items():
        print(f"- {model}: " + "、".join(f"{key} {n}" for key, n in counts.most_common()))
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    add = sub.add_parser("add")
    add.add_argument("ids", nargs="+")
    add.add_argument("--model", required=True)
    add.add_argument("--via", required=True, choices=VIAS)
    add.add_argument("--date", default=date.today().isoformat())
    sub.add_parser("check")
    sub.add_parser("stats")
    args = parser.parse_args()
    return {"add": cmd_add, "check": cmd_check, "stats": cmd_stats}[args.command](args)


if __name__ == "__main__":
    sys.exit(main())
