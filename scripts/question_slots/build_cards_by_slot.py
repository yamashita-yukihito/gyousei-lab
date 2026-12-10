"""問番号ごとの出題傾向で使う cards_by_slot.json を頻出度監査正本から書き出す。

正本は非公開編集データの頻出度監査（curation/card_frequency_2006_2025.json）と
学習カード正本（content/explanation_cards.json）。

集め方:
- 平成28年度以降（2016年〜）の recent.questionKeys・exam2026.questionKeys・
  crossSubject（2016年以降）の問番号を数える。
- 平成28年度以降に出題が1回も無いカードだけは、旧10年（archive）の問番号から補う。
  ただし平成28年度の並び替えで問番号が1つずれた行政法の枠（問11〜26）は入れない。
- 各問番号の中は、その問番号での出題回数が多い順 → カードID昇順で並べる。

使い方:
  /opt/homebrew/bin/python3.12 scripts/question_slots/build_cards_by_slot.py          # 差分の確認だけ
  /opt/homebrew/bin/python3.12 scripts/question_slots/build_cards_by_slot.py --check  # 差分があれば終了コード1
  /opt/homebrew/bin/python3.12 scripts/question_slots/build_cards_by_slot.py --write  # cards_by_slot.json を書き出す
"""

from __future__ import annotations

import json
import os
import re
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CARDS_PATH = ROOT / "content" / "explanation_cards.json"
OUT_PATH = HERE / "cards_by_slot.json"

QUESTION_KEY_RE = re.compile(r"^(\d{4})-q(\d+)$")
MIN_RECENT_YEAR = 2016
# 平成28年度の行政不服審査法改正で問番号が1つずれた行政法の枠（問11〜26）は旧10年から補わない。
SHIFTED_ARCHIVE_SLOTS = range(11, 27)


def data_root() -> Path:
    return Path(
        os.environ.get(
            "GYOUSEI_DATA_ROOT",
            os.path.expanduser("~/.local/share/yuki-services/gyousei-lab/authoring"),
        )
    )


def audit_path() -> Path:
    return data_root() / "curation" / "card_frequency_2006_2025.json"


def archive_catalog_path() -> Path:
    return data_root() / "all_subjects" / "archive_2006_2015" / "catalog" / "questions.json"


def _parse_question_key(key: str) -> tuple[int, int] | None:
    match = QUESTION_KEY_RE.match(str(key))
    if not match:
        return None
    return int(match.group(1)), int(match.group(2))


def generate_cards_by_slot(
    card_ids: set[str],
    audit_cards: list[dict],
    archive_question_numbers: dict[str, int] | None = None,
) -> dict[str, list[str]]:
    """頻出度監査正本から問番号ごとのカードID一覧を組み立てる。"""
    archive_map = archive_question_numbers or {}
    slot_counts: dict[int, dict[str, int]] = defaultdict(lambda: defaultdict(int))

    for entry in audit_cards:
        cid = entry.get("cardId")
        if not cid or cid not in card_ids:
            continue

        recent_slots: list[int] = []
        for section in ("recent", "exam2026"):
            block = entry.get(section)
            if not isinstance(block, dict):
                continue
            for qk in block.get("questionKeys") or []:
                parsed = _parse_question_key(qk)
                if parsed and parsed[0] >= MIN_RECENT_YEAR and 1 <= parsed[1] <= 60:
                    recent_slots.append(parsed[1])

        for cs in entry.get("crossSubject") or []:
            if not isinstance(cs, dict):
                continue
            parsed = _parse_question_key(cs.get("questionKey", ""))
            if parsed and parsed[0] >= MIN_RECENT_YEAR and 1 <= parsed[1] <= 60:
                recent_slots.append(parsed[1])

        if recent_slots:
            for qn in recent_slots:
                slot_counts[qn][cid] += 1
            continue

        # 平成28年度以降に出題が無いカードだけは、ずれの無い旧10年の問番号から補う。
        arch = entry.get("archive")
        if not isinstance(arch, dict):
            continue
        arch_slots: list[int] = []
        for qk in arch.get("questionKeys") or []:
            parsed = _parse_question_key(qk)
            if parsed and 1 <= parsed[1] <= 60:
                arch_slots.append(parsed[1])
        for qid in arch.get("questionIds") or []:
            qn = archive_map.get(qid)
            if qn and 1 <= qn <= 60:
                arch_slots.append(qn)
        for qn in arch_slots:
            if qn not in SHIFTED_ARCHIVE_SLOTS:
                slot_counts[qn][cid] += 1

    result: dict[str, list[str]] = {}
    for qn in sorted(slot_counts):
        counts = slot_counts[qn]
        result[str(qn)] = sorted(counts.keys(), key=lambda cid: (-counts[cid], cid))
    return result


def load_archive_question_numbers(path: Path | None = None) -> dict[str, int]:
    catalog = path or archive_catalog_path()
    if not catalog.is_file():
        return {}
    data = json.loads(catalog.read_text(encoding="utf-8"))
    out: dict[str, int] = {}
    for entry in data.get("entries") or []:
        cid = entry.get("catalogId")
        qn = entry.get("questionNumber")
        if cid and isinstance(qn, int):
            out[cid] = qn
    return out


def build_from_disk() -> dict[str, list[str]]:
    cards = json.loads(CARDS_PATH.read_text(encoding="utf-8"))["items"]
    card_ids = {c["id"] for c in cards}
    audit = json.loads(audit_path().read_text(encoding="utf-8"))["cards"]
    archive_map = load_archive_question_numbers()
    return generate_cards_by_slot(card_ids, audit, archive_map)


def format_json(data: dict[str, list[str]]) -> str:
    return json.dumps(data, ensure_ascii=False, indent=1) + "\n"


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    if not audit_path().is_file():
        print(f"error: 頻出度監査正本が見つかりません: {audit_path()}", file=sys.stderr)
        return 2

    generated = build_from_disk()
    text = format_json(generated)
    current = OUT_PATH.read_text(encoding="utf-8") if OUT_PATH.is_file() else ""

    if "--write" in args:
        OUT_PATH.write_text(text, encoding="utf-8")
        covered = {cid for cids in generated.values() for cid in cids}
        print(f"wrote {OUT_PATH} ({len(generated)} slots, {len(covered)} unique cards)")
        return 0

    if current == text:
        print("unchanged")
        return 0

    cur_data = json.loads(current) if current else {}
    cur_pairs = {(int(k), cid) for k, v in cur_data.items() for cid in v}
    new_pairs = {(int(k), cid) for k, v in generated.items() for cid in v}
    added = sorted(new_pairs - cur_pairs)
    removed = sorted(cur_pairs - new_pairs)
    print(f"differs: +{len(added)} -{len(removed)} (use --write to update)")
    for qn, cid in added[:20]:
        print(f"  + Q{qn} {cid}")
    if len(added) > 20:
        print(f"  ... and {len(added) - 20} more added")
    for qn, cid in removed[:20]:
        print(f"  - Q{qn} {cid}")
    if len(removed) > 20:
        print(f"  ... and {len(removed) - 20} more removed")
    return 1 if "--check" in args else 0


if __name__ == "__main__":
    raise SystemExit(main())
