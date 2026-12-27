"""学習カード正本と補助ファイルのずれ・漏れ候補を一覧表示する（読み取り専用）。

既存テストが見ている必須項目に加え、テストでは自動判定しにくい「漏れ候補（警告）」
および既存テストが読んでいないファイル（analysis.json、⑥の装飾記法、③の記事URL等）
を1本で点検する。本試験の分析でカードを足した直後の確認にも使える。

使い方:
  /opt/homebrew/bin/python3.12 scripts/check_card_sync.py                    # 全体のずれ・漏れ候補を一覧表示
  /opt/homebrew/bin/python3.12 scripts/check_card_sync.py --card <ID>...     # 指定カードの確認表を表示
  /opt/homebrew/bin/python3.12 scripts/check_card_sync.py --strict           # エラーがあれば終了コード1
  /opt/homebrew/bin/python3.12 scripts/check_card_sync.py --json             # JSON形式で出力
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARDS_PATH = ROOT / "content" / "explanation_cards.json"
HITOKOTO_PATH = ROOT / "static" / "assets" / "card-hitokoto.json"
HINTS_PATH = ROOT / "static" / "assets" / "card-hints.json"
A_ROLE_PATH = ROOT / "static" / "assets" / "card-a-role.json"
RELATED_SPOTS_PATH = ROOT / "static" / "assets" / "related-spots.json"
APP_JS_PATH = ROOT / "static" / "app.js"
EPISODES_PATH = ROOT / "scripts" / "card_video" / "episodes.json"
SLOTS_PATH = ROOT / "scripts" / "question_slots" / "cards_by_slot.json"
MEMORIZE_MAP_PATH = ROOT / "static" / "memorize-map" / "content.md"
ANALYSIS_PATH = ROOT / "static" / "exam-analysis-2026" / "analysis.json"
PRACTICE_PATH = ROOT / "static" / "exam-practice" / "sets.json"

SUBJECT_MAP_PATH = {
    "administrative-law": ROOT / "static" / "gyosei-map" / "content.md",
    "civil-law": ROOT / "static" / "minpo-map" / "content.md",
    "constitutional-law": ROOT / "static" / "kenpo-map" / "content.md",
    "commercial-law": ROOT / "static" / "shoho-map" / "content.md",
    "legal-foundations": ROOT / "static" / "kiso-map" / "content.md",
    "general-knowledge": ROOT / "static" / "chishiki-map" / "content.md",
}

SUBJECT_LABELS = {
    "administrative-law": "行政法",
    "civil-law": "民法",
    "constitutional-law": "憲法",
    "commercial-law": "商法・会社法",
    "legal-foundations": "基礎法学",
    "general-knowledge": "基礎知識",
}

MARKUP_RE = re.compile(r"(__|@@|\*\*|==|~~)")
CARD_ID_IN_MD_RE = re.compile(r"[a-z]+-[a-z0-9-]+-\d{3}")
MEMORIZE_KEYWORDS = ("処分性", "原告適格", "訴えの利益")
FINANCE_ARTICLE_HINTS = ("ファイナンス", "財務省の資料", "財務省広報誌")
# 本試験形式の練習で、肢に「正面から扱うカード」として結ぶ⑤の relation と出典の relationship。
# 組み立ての道具（非公開領域の exam_practice/assemble.py）の MAIN_RELATIONS・MAIN_SOURCES と同じにしておく。
PRACTICE_MAIN_RELATIONS = {"same_rule", "opposite_claim", "wording_variant", "exception", "condition", "application", "parallel_rule", "contrast"}
PRACTICE_MAIN_SOURCES = {"provider-explanation-primary", "direct-topic", "repeated-wording"}
PRACTICE_REBUILD = "sets.json を組み立て直す（非公開領域の exam_practice/assemble.py。bundle の差し替えのあと）"

# 警告を確かめて「対象外」と決めたもの。(check, カードID) → 判断の日付と理由。
# ここに入れた組は警告の一覧から外し、件数だけを「確認済み・対象外」として出す。
# 中身を直したら（Aを差し替えた、分野を変えた等）判断が変わりうるので、そのときは外して見直す。
REVIEWED_NOT_APPLICABLE: dict[tuple[str, str], str] = {
    ("card_a_role_candidate", "con-court-judge-discipline-001"):
        "2026-12-10 Aは裁判官分限法2条（懲戒の種類）の条文の説明で、判例の文ではない（AGENTS.md §5：条文の説明だけのカードには付けない）",
    ("card_a_role_candidate", "con-diet-member-privilege-001"):
        "2026-12-27 Aは憲法50条・75条の条文を組み替えた肢で、判例の文ではない",
    ("card_a_role_candidate", "con-diet-autonomy-discipline-001"):
        "2026-12-28 A（令和6年問7肢5）は実在しない最高裁判例を書いた誤りの肢で、判例の物差し・当てはめではない（AGENTS.md §5）",
    ("memorize_only_candidate", "gyo-legislation-circular-nature-001"):
        "2026-12-10 行政立法全体（法規命令と行政規則・委任命令・政令の罰則）の理解もの。判例の結論だけを覚える範囲（docs/rules/memorize-quiz.md §5.1）ではない",
    ("memorize_only_candidate", "gyo-litigation-nonaction-period-001"):
        "2026-12-10 出訴期間（行訴法14条・38条）の条文の論点。判例ごとの○×を覚える範囲（§5.1）ではない",
    ("memorize_only_candidate", "gyo-litigation-invalidity-subsidiarity-001"):
        "2026-12-10 無効等確認訴訟の原告適格・補充性（行訴法36条）の条文の要件。判例ごとの○×を覚える範囲（§5.1）ではない",
    # 憲法の⑤の role（AGENTS.md §5：判例を問う問題の肢と「判例によれば」とある肢だけに付ける）。
    # 以下は、role の無い肢がどれも学説・条文・運用・一般知識・法令の問題の肢で、付けないのが正しいと確かめたもの（A8）。
    ("constitutional_rpq_role", "con-exp-vagueness-001"):
        "2026-12-10 令和2年問4肢1〜3は表現規制の学説（内容規制・内容中立規制・低価値表現）の説明で、判例の肢ではない",
    ("constitutional_rpq_role", "con-hr-foreigner-local-vote-001"):
        "2026-12-10 role の無い肢は、法令を問う問題（令和8年問2・平成18年問2）と地方自治法の直接請求・監査請求（平成19年問22・平成21年問22）の肢。2026-12-26 に足した地方自治法の11肢（平成18年問24〜令和5年問23）も同じ",
    ("constitutional_rpq_role", "con-hr-foreigner-social-security-001"):
        "2026-12-10 role の無い肢は、法令を問う問題（令和8年問2・平成18年問2）、一般知識（令和6年問50）、国家賠償法・情報公開法の条文の肢",
    ("constitutional_rpq_role", "con-detainee-reading-001"):
        "2026-12-10 令和元年問55エは基礎知識の通信の秘密（刑事収容施設法の信書の検査）の条文の肢",
    ("constitutional_rpq_role", "con-dissolution-001"):
        "2026-12-10 令和2年問6の肢1・3・4は解散の運用・政府見解、肢5は解散権の根拠の学説で、判例の肢は肢2だけ",
    ("constitutional_rpq_role", "con-diet-party-list-expulsion-001"):
        "2026-12-10 令和元年問3アは公職選挙法の繰上補充の条文の説明。判例（日本新党事件）の肢は令和8年問6の肢だけ",
    ("card_a_role_candidate", "con-diet-party-list-expulsion-001"):
        "2026-12-10 Aは公職選挙法の繰上補充の条文の説明で、判例の文ではない（AGENTS.md §5）",
    ("constitutional_rpq_role", "con-court-judge-discipline-001"):
        "2026-12-10 令和元年問7肢1・2と令和5年問5肢5は裁判官分限法・弾劾の制度（条文）の肢。判例の肢は令和4年問7肢5だけ",
    ("constitutional_rpq_role", "con-finance-tax-legality-001"):
        "2026-12-10 令和8年問7は文章の趣旨を問う問題で、肢2は財政法の仕組みの説明。判例の肢ではない",
    ("constitutional_rpq_role", "con-academic-freedom-001"):
        "2026-12-10 平成30年問4肢2は研究規制の法制度（罰則による規制の有無）の説明で、判例の肢ではない",
    ("constitutional_rpq_role", "con-civil-servant-political-act-001"):
        "2026-12-12 平成26年問24肢3と平成27年問26肢5は、行政法の公務員法の問（国家公務員法・地方公務員法の条文）の肢で、判例の肢ではない",
    ("constitutional_rpq_role", "con-priv-self-info-001"):
        "2026-12-27 平成26年問3肢3は、プライバシーの権利の学説（自己に関する情報をコントロールする権利）を聞く肢で、判例の肢ではない",
    ("constitutional_rpq_role", "con-court-open-001"):
        "2026-12-27 令和5年問4肢3は、裁判を受ける権利（32条）の性質を聞く肢で、判例の肢ではない",
    ("constitutional_rpq_role", "con-diet-member-privilege-001"):
        "2026-12-27 role の無い肢は、憲法と国会法の条文を聞く肢。令和6年問7肢5は、実在しない判例を書いた肢（con-diet-autonomy-discipline-001 でも付けていない）",
    ("constitutional_rpq_role", "con-diet-autonomy-discipline-001"):
        "2026-12-28 判例（最大判令2.11.25）を問う令和元年問3エだけに role=rule を付けた。ほかの肢は憲法55・58・62条の条文・学説（令和2年問5・令和5年問5肢2・令和元年問3ウ）や実在しない判例（令和6年問7肢5）の肢",
    ("constitutional_rpq_role", "con-due-process-standing-001"):
        "2026-12-28 判例を問う令和2年問7ア〜オ・令和4年問5肢1〜5の10肢には role を付けた。role の無い平成19年問7肢3・4は憲法31条の一般的な説明を聞く問題の肢",
    ("constitutional_rpq_role", "con-soc-public-worker-strike-001"):
        "2026-12-12 平成26年問24肢2は、行政法の公務員法の問（地方公務員法37条・地方公営企業等の労働関係に関する法律11条）の肢で、判例の肢ではない",
    ("cards_by_slot", "gyo-aps-civil-servant-exemption-001"):
        "2026-12-12 出題は旧10年の平成22年問25・平成25年問26だけで、どちらも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
    ("cards_by_slot", "gyo-act-civil-servant-special-post-001"):
        "2026-12-12 出題は旧10年の平成21年問25・平成25年問26だけで、どちらも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
    ("cards_by_slot", "gyo-act-civil-servant-appeal-001"):
        "2026-12-12 出題は旧10年の平成21年問25・平成25年問26だけで、どちらも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
    ("cards_by_slot", "gyo-act-civil-servant-criminal-trial-001"):
        "2026-12-12 出題は旧10年の平成22年問25・平成25年問26だけで、どちらも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
    ("cards_by_slot", "gyo-act-civil-servant-status-discipline-001"):
        "2026-12-12 出題は旧10年の平成22年問25・平成27年問26だけで、どちらも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
    ("cards_by_slot", "gyo-state-comp-private-delegation-001"):
        "2026-12-13 出題は旧10年の平成21年問25・平成23年問20・平成26年問19だけで、どれも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
    ("cards_by_slot", "gyo-act-ministry-posts-001"):
        "2026-12-14 出題は旧10年の平成21年問26・平成25年問25だけで、どちらも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
    ("cards_by_slot", "gyo-aps-hearing-notice-001"):
        "2026-12-25 出題は旧10年の平成19年・平成23年・平成25年の各問11だけで、どれも平成28年度の並び替えで問番号がずれた行政法の枠（問11〜26）なので、"
        "問番号ごとの索引には入れない（build_cards_by_slot.py の SHIFTED_ARCHIVE_SLOTS）",
}


def data_root() -> Path:
    return Path(
        os.environ.get(
            "GYOUSEI_DATA_ROOT",
            os.path.expanduser("~/.local/share/yuki-services/gyousei-lab/authoring"),
        )
    )


def _load_json(path: Path) -> dict | None:
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def _extract_memorize_only_ids(app_js_text: str) -> set[str]:
    match = re.search(
        r"MEMORIZE_ONLY_CARD_IDS\s*=\s*new Set\(\[([^\]]+)\]\)",
        app_js_text,
        re.DOTALL,
    )
    if not match:
        return set()
    return set(re.findall(r'"([^"]+)"', match.group(1)))


def _extract_md_card_ids(path: Path) -> set[str]:
    if not path.is_file():
        return set()
    return set(CARD_ID_IN_MD_RE.findall(path.read_text(encoding="utf-8")))


def _strip_markup(text: str) -> str:
    return re.sub(r"(\*\*|==|__|@@|~~)", "", text)


def _practice_key(raw_id: str) -> str:
    """出典の rawId のうち `official-r6-q11` の形は、練習の問の書き方（令和6年問11）に直す。ほかはそのまま。"""
    m = re.fullmatch(r"official-([hr])(\d+)-q(\d+)", raw_id)
    if not m:
        return raw_id
    return f"{'平成' if m[1] == 'h' else '令和'}{'元' if m[2] == '1' else m[2]}年問{m[3]}"


def practice_links(cards: list[dict]) -> dict[tuple[str, str], dict[str, bool]]:
    """{(問ID か「令和6年問11」, 肢): {カードID: 正面から扱うか}} を、カードの⑤と出典（sourceRefs）の両方から作る。"""
    out: dict[tuple[str, str], dict[str, bool]] = {}
    for c in cards:
        pairs = []
        for r in c.get("relatedPastQuestions") or []:
            qid, sep, label = (r.get("choiceId") or "").partition(":choice:")
            if sep:
                pairs.append((qid, label, r.get("relation") in PRACTICE_MAIN_RELATIONS))
        for r in c.get("sourceRefs") or []:
            if r.get("rawId") and r.get("choiceNumber"):
                pairs.append((_practice_key(r["rawId"]), str(r["choiceNumber"]), r.get("relationship") in PRACTICE_MAIN_SOURCES))
        for qid, label, main in pairs:
            row = out.setdefault((qid, label), {})
            row[c["id"]] = row.get(c["id"], False) or main
    return out


def _practice_cards(ctx: dict, question: dict, label: str) -> dict[str, bool]:
    """練習の1つの肢に結ばれるはずのカード。{カードID: 正面から扱うか}"""
    out: dict[str, bool] = {}
    for key in (question["questionId"], question["exam"]):
        for cid, main in ctx["practice_links"].get((key, label), {}).items():
            out[cid] = out.get(cid, False) or main
    return out


def practice_gaps(ctx: dict) -> list[tuple[str, str, set[str], set[str]]]:
    """本試験形式の練習の肢で、カードとの結びが今の⑤・出典と違うもの。[(年度と問番号, 肢, 足りないカード, 余分なカード)]"""
    gaps = []
    for group in (ctx["practice"] or {}).get("sets", []):
        for q in group.get("questions", []):
            for label in q.get("notes") or {}:
                want = _practice_cards(ctx, q, label)
                main = {cid for cid, is_main in want.items() if is_main}
                have = set((q.get("links") or {}).get(label, []))
                near = set((q.get("near") or {}).get(label, []))
                if have != main:
                    gaps.append((q["exam"], label, main - have, have - main))
                elif not main and (bool(near) != bool(want) or near - set(want)):  # 近い論点のカードは、正面から扱うカードが無い肢だけに2枚まで出す
                    gaps.append((q["exam"], label, set() if near else set(want), near - set(want)))
    return gaps


def load_context(root: Path = ROOT, private_root: Path | None = None) -> dict:
    priv = private_root if private_root is not None else data_root()
    cards = json.loads((root / "content" / "explanation_cards.json").read_text(encoding="utf-8"))["items"]
    card_map = {c["id"]: c for c in cards}

    hitokoto = (_load_json(root / "static" / "assets" / "card-hitokoto.json") or {}).get("cards", {})
    hints = (_load_json(root / "static" / "assets" / "card-hints.json") or {}).get("cards", {})
    a_role = (_load_json(root / "static" / "assets" / "card-a-role.json") or {}).get("cards", {})
    related_spots = (_load_json(root / "static" / "assets" / "related-spots.json") or {}).get("spots", {})
    episodes_data = _load_json(root / "scripts" / "card_video" / "episodes.json") or {}
    episodes_regular: dict[str, list[str]] = {}
    for ep in episodes_data.get("episodes", []):
        if ep.get("group") == "特集":
            continue
        for cid in ep.get("cardIds", []):
            episodes_regular.setdefault(cid, []).append(ep["id"])

    slots_data = _load_json(root / "scripts" / "question_slots" / "cards_by_slot.json") or {}
    card_to_slots: dict[str, list[int]] = {}
    for q_str, cids in slots_data.items():
        for cid in cids:
            card_to_slots.setdefault(cid, []).append(int(q_str))
    for cids in card_to_slots.values():
        cids.sort()

    subject_maps = {
        subj: _extract_md_card_ids(root / path.relative_to(ROOT))
        for subj, path in SUBJECT_MAP_PATH.items()
    }
    memorize_map = _extract_md_card_ids(root / "static" / "memorize-map" / "content.md")
    app_js_path = root / "static" / "app.js"
    memorize_only_ids = (
        _extract_memorize_only_ids(app_js_path.read_text(encoding="utf-8"))
        if app_js_path.is_file()
        else set()
    )
    analysis = _load_json(root / "static" / "exam-analysis-2026" / "analysis.json")
    practice = _load_json(root / "static" / "exam-practice" / "sets.json")

    audit_raw = _load_json(priv / "curation" / "card_frequency_2006_2025.json")
    audit_map = (
        {entry["cardId"]: entry for entry in audit_raw.get("cards", [])}
        if audit_raw
        else None
    )

    rqs_raw = _load_json(priv / "canonical" / "related_question_source.json")
    rqs_choices = (
        {ch["choiceId"]: ch for ch in rqs_raw.get("choices", [])}
        if rqs_raw
        else None
    )

    return {
        "root": root,
        "cards": cards,
        "card_map": card_map,
        "hitokoto": hitokoto,
        "hints": hints,
        "a_role": a_role,
        "related_spots": related_spots,
        "episodes_regular": episodes_regular,
        "card_to_slots": card_to_slots,
        "subject_maps": subject_maps,
        "memorize_map": memorize_map,
        "memorize_only_ids": memorize_only_ids,
        "analysis": analysis,
        "practice": practice,
        "practice_links": practice_links(cards),
        "audit_map": audit_map,
        "rqs_choices": rqs_choices,
    }


def inspect_all(ctx: dict) -> dict:
    """全カードと補助ファイルのずれ（errors）と漏れ候補（warnings）を集計する。"""
    errors: list[dict] = []
    warnings: list[dict] = []
    card_ids = set(ctx["card_map"])
    root: Path = ctx["root"]

    # 1. analysis.json のカードID・図ファイルの実在（既存テストが見ていない）
    analysis = ctx["analysis"]
    if analysis:
        for q in analysis.get("questions", []):
            qnum = q.get("q")
            for cid in (q.get("cardOnly") or {}).get("cards") or []:
                if cid not in card_ids:
                    errors.append({
                        "check": "analysis_card_id",
                        "target": f"問{qnum}",
                        "message": f"cardOnly.cards に実在しないカードID: {cid}",
                    })
            for fig in q.get("figures") or []:
                fcid = fig.get("card")
                if fcid and fcid not in card_ids:
                    errors.append({
                        "check": "analysis_figure_card",
                        "target": f"問{qnum}",
                        "message": f"figures[].card に実在しないカードID: {fcid}",
                    })
                src = fig.get("src", "")
                if src and not (root / "static" / src).is_file():
                    errors.append({
                        "check": "analysis_figure_src",
                        "target": f"問{qnum}",
                        "message": f"figures[].src のファイルが無い: static/{src}",
                    })

    # 2. カード単位の検査
    missing_spots_non_r8: dict[str, str] = {}  # choiceId -> subjectId（重複除去）
    missing_spots_exam2026: list[str] = []

    for c in ctx["cards"]:
        cid = c["id"]
        subj = c.get("subjectId", "")

        # 2a. 必須補助ファイルの欠落（エラー）
        if cid not in ctx["hitokoto"]:
            errors.append({"check": "hitokoto", "target": cid, "message": "card-hitokoto.json に無い"})
        if not c.get("correct") and not (ctx["hints"].get(cid) or {}).get("break"):
            errors.append({"check": "card_hints_break", "target": cid, "message": "×カードだが card-hints.json に break が無い"})
        if subj in ctx["subject_maps"] and cid not in ctx["subject_maps"][subj]:
            errors.append({"check": "subject_map", "target": cid, "message": f"科目別マップ（{SUBJECT_LABELS.get(subj, subj)}）に無い"})
        freq_label = (c.get("frequency") or {}).get("label", "")
        if freq_label in ("頻出", "最頻出") and cid not in ctx["memorize_map"]:
            errors.append({"check": "memorize_map", "target": cid, "message": f"{freq_label}だが memorize-map に無い"})
        ep_count = len(ctx["episodes_regular"].get(cid, []))
        if ep_count != 1:
            errors.append({"check": "video_episodes", "target": cid, "message": f"動画の通常回への収録数が1ではない（{ep_count}回）"})
        if ctx["audit_map"] is not None and cid not in ctx["audit_map"]:
            errors.append({"check": "frequency_audit", "target": cid, "message": "頻出度監査正本に無い"})
        if freq_label != "未出題" and cid not in ctx["card_to_slots"]:
            warnings.append({"check": "cards_by_slot", "target": cid, "message": "cards_by_slot.json に無い（build_cards_by_slot.py を確認）"})

        # 2b. ⑥ crossFieldComparisons の装飾記法漏れ（画面では素文字列で出るためエラー）
        for idx, comp in enumerate(c.get("crossFieldComparisons") or []):
            for field in ("title", "explanation", "memoryCue"):
                val = comp.get(field, "")
                if val and MARKUP_RE.search(val):
                    errors.append({
                        "check": "comparison_markup",
                        "target": cid,
                        "message": f"⑥[{idx}].{field} に未対応の装飾記法が入っている",
                    })

        # 2c. ③根拠資料の記事URL漏れ候補（財政広報誌などへの言及があるのにURL無し）
        body_blob = "\n".join([
            str(c.get("correction") or ""),
            str(c.get("memoryPoint") or ""),
            *(str(v) for v in (c.get("explanations") or {}).values()),
        ])
        if any(h in body_blob for h in FINANCE_ARTICLE_HINTS):
            legal_blob = "\n".join(str(x) for x in (c.get("legalBasis") or []))
            if "http://" not in legal_blob and "https://" not in legal_blob:
                warnings.append({
                    "check": "finance_article_url",
                    "target": cid,
                    "message": "本文で広報誌・資料に触れているが legalBasis にURLが無い",
                })

        # 2d. card-a-role.json の付け漏れ候補（⑤に role があるのに A の印が無い）
        rpqs = c.get("relatedPastQuestions") or []
        rpq_roles = [r.get("role") for r in rpqs if r.get("role")]
        if rpq_roles and cid not in ctx["a_role"]:
            warnings.append({
                "check": "card_a_role_candidate",
                "target": cid,
                "message": f"⑤に role が {len(rpq_roles)} 件あるが card-a-role.json に無い（Aが条文説明なら対象外で正常）",
            })

        # 2e. 憲法の⑤の role 混在 / exam2026 の⑤の note 漏れ候補
        if subj == "constitutional-law" and rpq_roles and len(rpq_roles) < len(rpqs):
            missing_role_ids = [r["choiceId"] for r in rpqs if not r.get("role")]
            warnings.append({
                "check": "constitutional_rpq_role",
                "target": cid,
                "message": f"憲法カードで⑤に role の有無が混在（無し {len(missing_role_ids)} 件: {', '.join(missing_role_ids[:3])}）",
            })
        for r in rpqs:
            chid = r.get("choiceId", "")
            if chid.startswith("exam2026:") and not (r.get("note") or "").strip():
                warnings.append({
                    "check": "exam2026_rpq_note",
                    "target": cid,
                    "message": f"令和8年度の⑤（{chid}）にひとこと（note）が無い",
                })

        # 2f. MEMORIZE_ONLY_CARD_IDS の候補
        if subj == "administrative-law" and cid not in ctx["memorize_only_ids"]:
            topic_text = f"{c.get('topic', '')} {c.get('subtopic', '')}"
            if any(kw in topic_text for kw in MEMORIZE_KEYWORDS):
                warnings.append({
                    "check": "memorize_only_candidate",
                    "target": cid,
                    "message": f"処分性/原告適格/訴えの利益に関わる可能性があるが MEMORIZE_ONLY_CARD_IDS に無い（{c.get('subtopic', '')}）",
                })

        # 2g. related-spots.json の×の肢の付け漏れ集計（非公開出典があるとき）
        if ctx["rqs_choices"] is not None:
            for r in rpqs:
                chid = r.get("choiceId", "")
                ch = ctx["rqs_choices"].get(chid)
                if ch and ch.get("currentEvaluation") is False and chid not in ctx["related_spots"]:
                    if chid.startswith("exam2026:"):
                        missing_spots_exam2026.append(f"{cid} -> {chid}")
                    else:
                        missing_spots_non_r8.setdefault(chid, subj)

    # 3. 補助ファイル側の孤児IDチェック（既存テストが見ていない・全体確認用）
    for name, id_set in (
        ("card-hitokoto.json", set(ctx["hitokoto"])),
        ("card-hints.json", set(ctx["hints"])),
        ("card-a-role.json", set(ctx["a_role"])),
    ):
        for orphan in sorted(id_set - card_ids):
            errors.append({"check": "orphan_id", "target": orphan, "message": f"{name} に実在しないカードIDがある"})

    # 4. 本試験形式の練習の、肢とカードの結び（カードの⑤・出典を直したら組み立て直す。docs/rules/exam-practice.md §5.12）
    for exam, label, lack, extra in practice_gaps(ctx):
        parts = [f"足りない {', '.join(sorted(lack))}"] if lack else []
        parts += [f"余分 {', '.join(sorted(extra))}"] if extra else []
        warnings.append({
            "check": "exam_practice_links",
            "target": f"{exam}肢{label}",
            "message": f"本試験形式の練習のカードの結びが古い（{' / '.join(parts)}）。{PRACTICE_REBUILD}",
        })

    if missing_spots_exam2026:
        for item in missing_spots_exam2026:
            warnings.append({
                "check": "exam2026_missing_spot",
                "target": item.split(" -> ")[0],
                "message": f"令和8年度の×の肢に related-spots が無い: {item.split(' -> ')[1]}",
            })

    missing_spots_by_subject = Counter(missing_spots_non_r8.values())
    reviewed = []
    for w in warnings:
        reason = REVIEWED_NOT_APPLICABLE.get((w["check"], w["target"]))
        if reason:
            reviewed.append({**w, "reason": reason})
    warnings = [w for w in warnings if (w["check"], w["target"]) not in REVIEWED_NOT_APPLICABLE]
    return {
        "cardCount": len(ctx["cards"]),
        "hasPrivateAudit": ctx["audit_map"] is not None,
        "hasPrivateRqs": ctx["rqs_choices"] is not None,
        "errors": errors,
        "warnings": warnings,
        "reviewedNotApplicable": reviewed,
        "missingRelatedSpotsNonR8": {
            SUBJECT_LABELS.get(k, k): v for k, v in missing_spots_by_subject.most_common()
        },
        "missingRelatedSpotsNonR8Total": len(missing_spots_non_r8),
    }


def inspect_single_card(ctx: dict, cid: str) -> dict:
    """指定1枚のカードについて AGENTS.md §5 の確認表の全項目を返す。"""
    card = ctx["card_map"].get(cid)
    if not card:
        return {"cardId": cid, "exists": False, "rows": []}

    subj = card.get("subjectId", "")
    freq_label = (card.get("frequency") or {}).get("label", "")
    rpqs = card.get("relatedPastQuestions") or []
    rows: list[tuple[str, str, str]] = []

    # 1. 頻出度監査
    if ctx["audit_map"] is None:
        rows.append(("--", "頻出度監査正本", "非公開データが無いため省略"))
    elif cid in ctx["audit_map"]:
        cnt = ctx["audit_map"][cid]["combined"]["questionCount"]
        rows.append(("OK", "頻出度監査正本", f"{freq_label}（{cnt}問）"))
    else:
        rows.append(("MISS", "頻出度監査正本", "curation/card_frequency_2006_2025.json に無い"))

    # 2. ひとこと
    if cid in ctx["hitokoto"]:
        txt = _strip_markup(ctx["hitokoto"][cid])
        rows.append(("OK", "ひとこと (card-hitokoto)", f"{len(txt)}字"))
    else:
        rows.append(("MISS", "ひとこと (card-hitokoto)", "static/assets/card-hitokoto.json に無い"))

    # 3. 科目別マップ
    if subj in ctx["subject_maps"]:
        present = cid in ctx["subject_maps"][subj]
        rows.append((
            "OK" if present else "MISS",
            f"科目別マップ ({SUBJECT_LABELS.get(subj, subj)})",
            "掲載あり" if present else "未掲載",
        ))

    # 4. memorize-map
    in_mmap = cid in ctx["memorize_map"]
    if freq_label in ("頻出", "最頻出"):
        rows.append(("OK" if in_mmap else "MISS", "暗記と思考の仕分け", "掲載あり" if in_mmap else f"{freq_label}なのに未掲載"))
    else:
        rows.append(("OK" if in_mmap else "--", "暗記と思考の仕分け", "掲載あり" if in_mmap else f"{freq_label}（任意）"))

    # 5. カード動画の回
    eps = ctx["episodes_regular"].get(cid, [])
    rows.append((
        "OK" if len(eps) == 1 else "MISS",
        "カード動画の回 (episodes)",
        ", ".join(eps) if eps else "未登録",
    ))

    # 6. card-hints の break
    hint = ctx["hints"].get(cid) or {}
    if not card.get("correct"):
        brk = hint.get("break")
        rows.append(("OK" if brk else "MISS", "ヒント break (×カード)", brk.get("spot", "") if brk else "未設定"))
    else:
        rows.append(("--", "ヒント break (×カード)", "○カードのため不要"))

    # 7. card-a-role
    role = ctx["a_role"].get(cid)
    rpq_roles = [r.get("role") for r in rpqs if r.get("role")]
    if role:
        rows.append(("OK", "Aの役割 (card-a-role)", role))
    elif rpq_roles:
        rows.append(("WARN", "Aの役割 (card-a-role)", "未設定（⑤に role あり。Aが条文説明なら不要）"))
    else:
        rows.append(("--", "Aの役割 (card-a-role)", "未設定（判例カードなら設定）"))

    # 8. ⑤の×の肢の related-spots
    if ctx["rqs_choices"] is None:
        rows.append(("--", "⑤の×の肢 (related-spots)", "非公開出典が無いため省略"))
    else:
        false_choices = [
            r["choiceId"] for r in rpqs
            if (ctx["rqs_choices"].get(r["choiceId"]) or {}).get("currentEvaluation") is False
        ]
        missing = [ch for ch in false_choices if ch not in ctx["related_spots"]]
        if not false_choices:
            rows.append(("--", "⑤の×の肢 (related-spots)", "⑤に×の肢なし"))
        elif not missing:
            rows.append(("OK", "⑤の×の肢 (related-spots)", f"{len(false_choices)}/{len(false_choices)} 肢に印あり"))
        else:
            rows.append(("WARN", "⑤の×の肢 (related-spots)", f"未設定 {len(missing)}/{len(false_choices)} 肢: {', '.join(missing[:5])}"))

    # 9. cards_by_slot
    slots = ctx["card_to_slots"].get(cid, [])
    if freq_label == "未出題":
        rows.append(("--", "問番号スロット (cards_by_slot)", "未出題のため不要"))
    elif slots:
        rows.append(("OK", "問番号スロット (cards_by_slot)", ", ".join(f"問{n}" for n in slots)))
    else:
        rows.append(("WARN", "問番号スロット (cards_by_slot)", "未掲載（build_cards_by_slot.py --write を実行）"))

    # 10. MEMORIZE_ONLY_CARD_IDS
    if cid in ctx["memorize_only_ids"]:
        rows.append(("OK", "暗記クイズ入口 (MEMORIZE_ONLY)", "登録あり"))
    elif subj == "administrative-law" and any(kw in f"{card.get('topic', '')} {card.get('subtopic', '')}" for kw in MEMORIZE_KEYWORDS):
        rows.append(("WARN", "暗記クイズ入口 (MEMORIZE_ONLY)", "候補（処分性/原告適格/訴えの利益）"))
    else:
        rows.append(("--", "暗記クイズ入口 (MEMORIZE_ONLY)", "対象外"))

    # 11. ⑥の記法漏れ
    leaks = []
    for idx, comp in enumerate(card.get("crossFieldComparisons") or []):
        for field in ("title", "explanation", "memoryCue"):
            if MARKUP_RE.search(comp.get(field, "")):
                leaks.append(f"[{idx}].{field}")
    rows.append(("MISS" if leaks else "OK", "⑥の装飾記法チェック", ", ".join(leaks) if leaks else "混入なし"))

    # 12. 本試験形式の練習（この問の肢を⑤に載せているのに、練習の側に出ていないもの）
    used = {
        (q["exam"], label)
        for group in (ctx["practice"] or {}).get("sets", [])
        for q in group.get("questions", [])
        for label in q.get("notes") or {}
        if _practice_cards(ctx, q, label).get(cid)
    }
    stale = {(exam, label) for exam, label, lack, _ in practice_gaps(ctx) if cid in lack}
    if stale:
        rows.append(("WARN", "本試験形式の練習 (sets.json)", f"{', '.join(f'{e}肢{l}' for e, l in sorted(stale))} に出ていない。{PRACTICE_REBUILD}"))
    elif used:
        rows.append(("OK", "本試験形式の練習 (sets.json)", ", ".join(f"{e}肢{l}" for e, l in sorted(used))))
    else:
        rows.append(("--", "本試験形式の練習 (sets.json)", "練習に出ている問の肢は⑤に無い"))

    return {"cardId": cid, "exists": True, "subtopic": card.get("subtopic", ""), "rows": rows}


def print_report(result: dict) -> None:
    print(f"カード総数: {result['cardCount']}枚（監査正本: {'あり' if result['hasPrivateAudit'] else 'なし'} / ⑤出典: {'あり' if result['hasPrivateRqs'] else 'なし'}）")
    print(f"エラー: {len(result['errors'])}件 / 警告（漏れ候補）: {len(result['warnings'])}件")
    if result["errors"]:
        print("\n[エラー]")
        for e in result["errors"]:
            print(f"  - [{e['check']}] {e['target']}: {e['message']}")
    if result["warnings"]:
        print("\n[警告（確認・判断が要る候補）]")
        for w in result["warnings"]:
            print(f"  - [{w['check']}] {w['target']}: {w['message']}")
    reviewed = result.get("reviewedNotApplicable") or []
    if reviewed:
        print(f"\n[確認済み・対象外として警告から外した候補] {len(reviewed)}件（理由は REVIEWED_NOT_APPLICABLE。--json で表示）")
    if result["hasPrivateRqs"]:
        total = result["missingRelatedSpotsNonR8Total"]
        breakdown = "・".join(f"{k}{v}" for k, v in result["missingRelatedSpotsNonR8"].items())
        print(f"\n[⑤の×の肢の印（令和8年度以外）] 未設定 {total} 肢" + (f"（{breakdown}）" if breakdown else ""))


def print_card_check(report: dict) -> None:
    if not report["exists"]:
        print(f"error: カードが見つかりません: {report['cardId']}", file=sys.stderr)
        return
    print(f"\n=== {report['cardId']} ({report['subtopic']}) ===")
    for status, label, detail in report["rows"]:
        print(f"  [{status:4s}] {label}: {detail}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="学習カードと補助ファイルのずれ・漏れ候補を一覧表示する")
    parser.add_argument("--card", nargs="+", help="指定したカードIDの確認表だけを表示")
    parser.add_argument("--json", action="store_true", help="JSON形式で出力")
    parser.add_argument("--strict", action="store_true", help="エラーが1件以上あれば終了コード1を返す")
    args = parser.parse_args(argv)

    ctx = load_context()
    if args.card:
        reports = [inspect_single_card(ctx, cid) for cid in args.card]
        if args.json:
            print(json.dumps(reports, ensure_ascii=False, indent=2))
        else:
            for r in reports:
                print_card_check(r)
        has_miss = any(
            (not r["exists"]) or any(status == "MISS" for status, _, _ in r["rows"])
            for r in reports
        )
        return 1 if (args.strict and has_miss) else 0

    result = inspect_all(ctx)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print_report(result)
    return 1 if (args.strict and result["errors"]) else 0


if __name__ == "__main__":
    raise SystemExit(main())
