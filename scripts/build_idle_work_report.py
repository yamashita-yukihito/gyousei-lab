"""自律作業のまとめページ（static/ai-idle-work/）用の report.json を生成する。

正本は docs/ai-idle-work/ の LOG.md・TASKS.md・PROPOSAL_*.md（いずれも公開Git管理下）。
任意で docs/ai-idle-work/digest.json があれば、質問の回答済み整理と変更点の短い要約を重ねる。
digest.json に載っていない新しい回の記録は、自動で先頭へ短縮表示される。
非公開データや令和8年度の問題文は一切読まない。

使い方:
  /opt/homebrew/bin/python3.12 scripts/build_idle_work_report.py          # 差分の確認だけ
  /opt/homebrew/bin/python3.12 scripts/build_idle_work_report.py --check  # 差分があれば終了コード1
  /opt/homebrew/bin/python3.12 scripts/build_idle_work_report.py --write  # report.json を書き出す
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IDLE_DIR = ROOT / "docs" / "ai-idle-work"
LOG_PATH = IDLE_DIR / "LOG.md"
TASKS_PATH = IDLE_DIR / "TASKS.md"
DIGEST_PATH = IDLE_DIR / "digest.json"
OUT_PATH = ROOT / "static" / "ai-idle-work" / "report.json"

# 変更点・質問の本文に出てくる語から、ラボ内の関連画面へのリンクを自動で付ける。
PAGE_LINK_RULES: list[tuple[re.Pattern[str], str, str]] = [
    (re.compile(r"architecture\.html"), "全体構成図", "../architecture.html"),
    (re.compile(r"score-plan-2027\.html"), "令和9年度の得点設計", "../score-plan-2027.html"),
    (re.compile(r"schedule-2027\.html"), "令和9年度の予定", "../schedule-2027.html"),
    (re.compile(r"score-plan\.html"), "得点設計（令和8年度）", "../score-plan.html"),
    (re.compile(r"schedule\.html"), "試験日までの予定（令和8年度）", "../schedule.html"),
    (re.compile(r"plan-2027\.html"), "2027年の計画", "../plan-2027.html"),
    (re.compile(r"exam-result-2026\.html"), "令和8年度の結果", "../exam-result-2026.html"),
    (re.compile(r"exam-analysis-2026|analysis\.json"), "1問ずつの分析", "../exam-analysis-2026/"),
    (re.compile(r"question-slots|cards_by_slot"), "問番号ごとの出題傾向", "../question-slots/"),
    (re.compile(r"gyosei-d|行政法演習D"), "行政法演習D", "../gyosei-d/"),
    (re.compile(r"minpo-d|民法演習D"), "民法演習D", "../minpo-d/"),
    (re.compile(r"kenpo-d|憲法演習D"), "憲法演習D", "../kenpo-d/"),
    (re.compile(r"simple-rules|法律家の常識"), "法律家の常識", "../simple-rules/"),
    (re.compile(r"static/docs/index\.html|AIへの依頼文"), "AIへの依頼文", "../docs/"),
    (re.compile(r"related-spots|⑤の×の肢|⑤の令和8年度|⑤の `role`"), "○×学習（⑤を確認）", "../#study"),
]

SESSION_HEADING_RE = re.compile(
    r"^##\s+(\d{4}-\d{2}-\d{2}(?:[〜～-]\d{1,4}(?:-\d{1,2})*)?)（([^）]+)）\s*(.*)$"
)
TASK_CODE_RE = re.compile(r"(?<![A-Za-z0-9])([ABC]\d+(?:\(\d+\))*)")
COMMIT_RE = re.compile(r"\b([0-9a-f]{7})\b")
PROPOSAL_REF_RE = re.compile(r"(PROPOSAL_[A-Za-z0-9_-]+\.md)")
# 「カード `gyo-act-legal-reservation-001` を足した」の形から、その回に足したカードを拾う（2026-12-12）
ADDED_CARD_RE = re.compile(r"カード\s*`?([a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d{3})`?\s*を足した")
CARD_ID_IN_TICKS_RE = re.compile(r"`([a-z][a-z0-9]*(?:-[a-z0-9]+)*-\d{3})`")
NASHI_RE = re.compile(r"^なし(?:[。．\s（(]|$)")
CARDS_PATH = ROOT / "content" / "explanation_cards.json"


def _stable_id(prefix: str, key: str) -> str:
    digest = hashlib.sha1(key.strip().encode("utf-8")).hexdigest()[:10]
    return f"{prefix}:{digest}"


def _clean_md_inline(text: str) -> str:
    """表示用の素の文字列へ整える（太字・バッククォート記号を外す）。"""
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", text)
    s = re.sub(r"`([^`]+)`", r"\1", s)
    return re.sub(r"\s+", " ", s).strip()


def _shorten_sentence(text: str, max_chars: int = 95) -> str:
    """長文を最初の1文（または上限文字数）へ短くまとめる。"""
    s = _clean_md_inline(text)
    if not s:
        return ""
    first = s.split("。", 1)[0].strip()
    if first and len(first) + 1 <= max_chars:
        return first + ("。" if "。" in s else "")
    if len(s) <= max_chars:
        return s
    return s[: max_chars - 1].rstrip("、,・ ") + "…"


def _strip_commit_parens(title: str) -> str:
    """見出し末尾の（コミット abc1234）等を外して読みやすくする。"""
    s = re.sub(r"（(?:コミット\s*)?[0-9a-f]{7}(?:[〜～-][0-9a-f]{7})?[^）]*）", "", title)
    return re.sub(r"\s+", " ", s).strip()


def _detect_links(text: str) -> list[dict[str, str]]:
    links: list[dict[str, str]] = []
    seen_hrefs: set[str] = set()
    for pat, label, href in PAGE_LINK_RULES:
        if pat.search(text) and href not in seen_hrefs:
            seen_hrefs.add(href)
            links.append({"label": label, "href": href})
    return links


def _card_links(text: str) -> list[dict[str, str]]:
    """本文に `カードID` があれば、カードを開くリンクを1本にまとめて作る。"""
    ids: list[str] = []
    for cid in CARD_ID_IN_TICKS_RE.findall(text):
        if cid not in ids:
            ids.append(cid)
    if not ids:
        return []
    label = "カードを開く" if len(ids) == 1 else f"{len(ids)}枚をまとめて開く"
    return [{"label": label, "href": "../?cardIds=" + ",".join(ids) + "#study"}]


def _extract_title_and_body(raw: str) -> tuple[str, str]:
    """箇条書き1項目から見出し部分と本文を分ける。"""
    s = raw.strip()
    m = re.match(r"^\*\*([^*]+)\*\*(?:（([^）]+)）)?[：:。．\s]*(.*)$", s)
    if m:
        title = _clean_md_inline(m.group(1))
        paren = m.group(2)
        rest = _clean_md_inline(m.group(3))
        if paren and not rest:
            return title, f"（{paren}）"
        if paren:
            return f"{title}（{_clean_md_inline(paren)}）", rest
        return title, rest
    # 「見出し：本文」の形
    m2 = re.match(r"^([^：:。]{2,45})[：:]\s*(.+)$", s)
    if m2:
        return _clean_md_inline(m2.group(1)), _clean_md_inline(m2.group(2))
    cleaned = _clean_md_inline(s)
    # 最初の句点までをタイトルにする
    parts = cleaned.split("。", 1)
    if len(parts) == 2 and parts[1].strip() and len(parts[0]) <= 55:
        return parts[0] + "。", parts[1].strip()
    return cleaned, ""


def _parse_bullet_block(lines: list[str]) -> list[str]:
    """インデントされた子箇条書き＋折返し行を1項目ずつの文字列リストにまとめる。"""
    items: list[str] = []
    for line in lines:
        stripped = line.strip()
        if not stripped:
            continue
        if re.match(r"^-\s+", stripped):
            items.append(re.sub(r"^-\s+", "", stripped))
        elif items:
            items[-1] = items[-1] + " " + stripped
        else:
            items.append(stripped)
    return items


def parse_log(text: str) -> tuple[list[dict], list[dict]]:
    """LOG.md をセッション一覧と質問一覧へパースする。"""
    if "\n---\n" in text:
        body_text = text.split("\n---\n", 1)[1]
    else:
        body_text = text

    raw_sessions: list[tuple[str, list[str]]] = []
    cur_heading: str | None = None
    cur_lines: list[str] = []
    for line in body_text.splitlines():
        if line.startswith("## "):
            if cur_heading is not None:
                raw_sessions.append((cur_heading, cur_lines))
            cur_heading = line
            cur_lines = []
        elif cur_heading is not None:
            cur_lines.append(line)
    if cur_heading is not None:
        raw_sessions.append((cur_heading, cur_lines))

    sessions: list[dict] = []
    questions: list[dict] = []

    for heading, lines in raw_sessions:
        hm = SESSION_HEADING_RE.match(heading)
        if not hm:
            continue
        date_str, actor, title = hm.group(1), _clean_md_inline(hm.group(2)), _clean_md_inline(hm.group(3))
        session_id = _stable_id("s", heading)

        fields: list[tuple[str, str, list[str]]] = []
        for line in lines:
            if line.startswith("- "):
                content = line[2:]
                m_kv = re.match(r"^([^：:]+)[：:](.*)$", content)
                if m_kv:
                    fields.append((m_kv.group(1).strip(), m_kv.group(2).strip(), []))
                else:
                    fields.append(("追記", content.strip(), []))
            elif fields:
                fields[-1][2].append(line)

        changes: list[dict] = []
        confirms: list[dict] = []
        verified: list[str] = []
        not_found: list[str] = []
        notes: list[str] = []
        next_from = ""
        start_state = ""

        for raw_key, inline_val, sub_lines in fields:
            key = _clean_md_inline(raw_key)
            if key == "開始時の状態":
                joined = " ".join([inline_val] + [s.strip() for s in sub_lines if s.strip()]).strip()
                start_state = _clean_md_inline(joined)
            elif key == "やったこと":
                raw_items: list[str] = []
                if inline_val:
                    raw_items.append(inline_val)
                raw_items.extend(_parse_bullet_block(sub_lines))
                for raw_item in raw_items:
                    item_title, item_body = _extract_title_and_body(raw_item)
                    full_raw = raw_item
                    item_id = _stable_id("c", f"{heading}\n{item_title}")
                    changes.append({
                        "id": item_id,
                        "title": item_title,
                        "body": item_body,
                        "taskTags": sorted(set(TASK_CODE_RE.findall(full_raw))),
                        "commits": sorted(set(COMMIT_RE.findall(full_raw))),
                        "links": _detect_links(full_raw),
                        "proposals": sorted(set(PROPOSAL_REF_RE.findall(full_raw))),
                    })
            elif "追記" in key:
                full_raw = f"**{key}**：" + " ".join([inline_val] + [s.strip() for s in sub_lines if s.strip()]).strip()
                item_title, item_body = _extract_title_and_body(full_raw)
                item_id = _stable_id("c", f"{heading}\n{item_title}")
                changes.append({
                    "id": item_id,
                    "title": item_title,
                    "body": item_body or item_title,
                    "taskTags": sorted(set(TASK_CODE_RE.findall(full_raw))),
                    "commits": sorted(set(COMMIT_RE.findall(full_raw))),
                    "links": _detect_links(full_raw),
                    "proposals": sorted(set(PROPOSAL_REF_RE.findall(full_raw))),
                })
            elif key == "確かめたこと":
                if inline_val:
                    verified.append(
                        _clean_md_inline(
                            " ".join([inline_val] + [s.strip() for s in sub_lines if s.strip() and not s.strip().startswith("- ")])
                        )
                    )
                verified.extend(
                    _clean_md_inline(x)
                    for x in _parse_bullet_block([s for s in sub_lines if s.strip().startswith("- ") or not inline_val])
                )
                verified = [v for v in verified if v]
            elif key == "見つからなかったこと":
                if inline_val and not inline_val.startswith("なし"):
                    not_found.append(_clean_md_inline(inline_val))
                not_found.extend(_clean_md_inline(x) for x in _parse_bullet_block(sub_lines) if not x.startswith("なし"))
            elif key.startswith("気づいたこと"):
                if inline_val:
                    notes.append(_clean_md_inline(inline_val))
                notes.extend(_clean_md_inline(x) for x in _parse_bullet_block(sub_lines))
            elif key == "次の回はここから":
                joined = " ".join([inline_val] + [s.strip() for s in sub_lines if s.strip()]).strip()
                next_from = _clean_md_inline(joined)
            elif key == "確認してほしいこと":
                # 利用者に見てほしいことだけを書く欄（1回に0〜1件。README §6）。「なし」なら何も出さない
                raw_cs: list[str] = []
                if inline_val and not NASHI_RE.match(inline_val):
                    raw_cs.append(inline_val)
                raw_cs.extend(_parse_bullet_block(sub_lines))
                for raw_c in raw_cs:
                    if NASHI_RE.match(raw_c.strip()):
                        continue
                    # 「カード `ID` を足した」だけの項目は、日ごとの「AIが足したカード」のまとめ（1日1件）に入るので、
                    # 別の項目にしない（カードを足す回ごとに1件ずつ増えるのを防ぐ。2026-12-12）
                    if ADDED_CARD_RE.search(raw_c) and not re.sub(r"[\s。、．，・]+", "", ADDED_CARD_RE.sub("", raw_c)):
                        continue
                    c_title, c_body = _extract_title_and_body(raw_c)
                    confirms.append({
                        "id": _stable_id("k", f"{heading}\n{c_title}"),
                        "title": c_title,
                        "why": c_body,
                        "links": (_detect_links(raw_c) + _card_links(raw_c))[:3],
                    })
            elif key == "利用者に聞きたいこと":
                raw_qs: list[str] = []
                if inline_val and not re.match(r"^なし(?:[。．\s（(]|$)", inline_val):
                    raw_qs.append(inline_val)
                raw_qs.extend(_parse_bullet_block(sub_lines))
                for raw_q in raw_qs:
                    if re.match(r"^なし(?:[。．\s（(]|$)", raw_q.strip()):
                        continue
                    q_title, q_body = _extract_title_and_body(raw_q)
                    q_id = _stable_id("q", q_title)
                    questions.append({
                        "id": q_id,
                        "title": q_title,
                        "body": q_body or q_title,
                        "sessionId": session_id,
                        "sessionDate": date_str,
                        "sessionActor": actor,
                        "sessionTitle": title,
                        "taskTags": sorted(set(TASK_CODE_RE.findall(raw_q))),
                        "links": _detect_links(raw_q),
                        "proposals": sorted(set(PROPOSAL_REF_RE.findall(raw_q))),
                    })

        added_cards: list[str] = []
        for m_card in ADDED_CARD_RE.finditer("\n".join(lines)):
            if m_card.group(1) not in added_cards:
                added_cards.append(m_card.group(1))

        sessions.append({
            "id": session_id,
            "date": date_str,
            "actor": actor,
            "title": title,
            "startState": start_state,
            "changes": changes,
            "confirms": confirms,
            "addedCards": added_cards,
            "verified": verified,
            "notFound": not_found,
            "notes": notes,
            "nextFrom": next_from,
        })

    sessions.reverse()
    return sessions, questions


def _extract_status_badges(heading: str) -> tuple[str, list[str], str | None]:
    """見出しから本文タイトル・状態バッジ一覧・作業中テキストを抜き出す。"""
    badges = [_clean_md_inline(b) for b in re.findall(r"【([^】]+)】", heading)]
    clean_title = re.sub(r"【[^】]+】", "", heading).strip()
    active = next((b for b in badges if "作業中" in b), None)
    return _clean_md_inline(clean_title), badges, active


def _shorten_active_task(code: str, active_text: str) -> str:
    """作業中表示を短い1行へ整える。"""
    m_actor = re.search(r"(Opus\s*[\d.]+|Gemini\s*[\d.]*\s*Neon)", active_text)
    actor = m_actor.group(1) if m_actor else ""
    m_rem = re.search(r"([^。]+?を作業中)", active_text)
    if m_rem:
        scope = m_rem.group(1).replace("を作業中", "").strip()
        if len(scope) > 28:
            scope = re.sub(r"（[^）]+）", "", scope).strip()
        if len(scope) > 28:
            scope = scope[:27] + "…"
        return f"{code}（{actor + '・' if actor else ''}{scope}）"
    return f"{code}（{_shorten_sentence(active_text, 30)}）"


def parse_tasks(text: str) -> list[dict]:
    """TASKS.md から A・B のタスク進捗一覧を抜き出す。"""
    tasks: list[dict] = []
    section = ""
    for line in text.splitlines():
        if line.startswith("## A."):
            section = "A"
            continue
        if line.startswith("## B."):
            section = "B"
            continue
        if line.startswith("## C."):
            section = "C"
            continue

        if section == "A" and line.startswith("### "):
            raw_head = line[4:].strip()
            title, badges, active = _extract_status_badges(raw_head)
            code_m = re.match(r"^(A\d+)\.\s*(.*)$", title)
            code = code_m.group(1) if code_m else ""
            name = code_m.group(2) if code_m else title
            status = "未着手"
            if active:
                status = "作業中"
            elif any(b.startswith("済") for b in badges):
                status = "済"
            elif any(b.startswith("一部済") for b in badges):
                status = "一部済"
            elif any(b.startswith("停止") for b in badges):
                status = "停止"
            tasks.append({
                "group": "A",
                "code": code,
                "name": name,
                "status": status,
                "badges": badges,
                "active": active,
            })
        elif section == "B" and line.startswith("- **B"):
            m = re.match(r"^-\s+\*\*(B\d+)\.\s*([^*]+)\*\*(.*)$", line)
            if m:
                code = m.group(1)
                name = _clean_md_inline(m.group(2))
                rest = m.group(3)
                _, badges, active = _extract_status_badges(rest)
                status = "未着手"
                if active:
                    status = "作業中"
                elif any(b.startswith("済") for b in badges):
                    status = "済"
                elif any("案作成済" in b for b in badges):
                    status = "案作成済"
                tasks.append({
                    "group": "B",
                    "code": code,
                    "name": name,
                    "status": status,
                    "badges": badges,
                    "active": active,
                })
    return tasks


def parse_proposals(idle_dir: Path) -> dict[str, dict]:
    """PROPOSAL_*.md を読み込み、画面で展開表示できる構造にまとめる。"""
    proposals: dict[str, dict] = {}
    for path in sorted(idle_dir.glob("PROPOSAL_*.md")):
        raw = path.read_text(encoding="utf-8")
        lines = raw.splitlines()
        title = path.stem
        for line in lines:
            if line.startswith("# "):
                title = _clean_md_inline(line[2:])
                break
        summary_lines: list[str] = []
        in_sec1 = False
        options: list[dict] = []
        cur_opt: dict[str, list[str]] | None = None
        for line in lines:
            if line.startswith("## 1."):
                in_sec1 = True
                continue
            if line.startswith("## "):
                in_sec1 = False
                if cur_opt is not None:
                    options.append({"heading": cur_opt["heading"][0], "bullets": cur_opt["bullets"]})
                    cur_opt = None
                continue
            if in_sec1 and line.strip() and not line.strip().startswith("|"):
                summary_lines.append(_clean_md_inline(line))
            if line.startswith("### "):
                if cur_opt is not None:
                    options.append({"heading": cur_opt["heading"][0], "bullets": cur_opt["bullets"]})
                cur_opt = {"heading": [_clean_md_inline(line[4:])], "bullets": []}
            elif cur_opt is not None and line.strip().startswith("- "):
                cur_opt["bullets"].append(_clean_md_inline(line.strip()[2:]))
        if cur_opt is not None:
            options.append({"heading": cur_opt["heading"][0], "bullets": cur_opt["bullets"]})

        proposals[path.name] = {
            "file": path.name,
            "title": title,
            "summary": " ".join(summary_lines).strip(),
            "options": options,
            "sourcePath": f"docs/ai-idle-work/{path.name}",
        }
    return proposals


def apply_digest(
    sessions: list[dict],
    questions: list[dict],
    digest: dict | None,
    known_card_ids: set[str] | None = None,
) -> tuple[list[dict], list[dict], list[dict], list[dict]]:
    """LOG由来の生データに digest.json を重ね、ページに出すものだけを選ぶ。

    2026-12-12に利用者の依頼で作り直した（「確認事項の数が膨大すぎる。確認しなくていいようなことはここに入れなくて良い」）。
    「確認してほしいこと」（highlights）に入れるのは次の3つだけ。LOG の「やったこと」の箇条書きは自動では入れない。
      1. digest.json の highlights（手で選んだもの）
      2. LOG の各回の「確認してほしいこと：」欄（1回に0〜1件）
      3. その日に AI が足したカード（日ごとに1件にまとめ、全部を開くリンクを1本付ける）
    戻り値: (open_questions, resolved_questions, highlights, minor_changes)。minor_changes は互換のために残した空の一覧。
    """
    d = digest or {}
    resolved_map: dict[str, dict] = d.get("resolvedQuestions", {})
    q_overrides: dict[str, dict] = d.get("questionOverrides", {})
    curated_highlights: list[dict] = d.get("highlights", [])

    # 1) 質問を「いま返事が必要」と「回答済み」に分ける
    open_questions: list[dict] = []
    resolved_questions: list[dict] = []
    seen_resolved_groups: set[str] = set()

    for q in questions:
        qid = q["id"]
        if qid in resolved_map:
            res = resolved_map[qid]
            group_key = res.get("group") or qid
            if group_key in seen_resolved_groups:
                continue
            seen_resolved_groups.add(group_key)
            resolved_questions.append({
                "id": qid,
                "title": res.get("title") or q["title"],
                "decision": res.get("decision", "対応済み"),
                "decidedAt": res.get("decidedAt", ""),
                "links": res.get("links") if res.get("links") is not None else q.get("links", []),
            })
            continue

        ov = q_overrides.get(qid, {})
        points = ov.get("points")
        if points is None:
            short = _shorten_sentence(q["body"], 100)
            points = [short] if short and short != q["title"] else []
        open_questions.append({
            "id": qid,
            "date": q["sessionDate"],
            "actor": q["sessionActor"],
            "title": ov.get("title") or q["title"],
            "points": points,
            "options": ov.get("options", []),
            "gallery": ov.get("gallery", []),
            "galleryNote": ov.get("galleryNote", ""),
            "detail": q["body"] if q["body"] != q["title"] else "",
            "links": ov.get("links") if ov.get("links") is not None else q.get("links", [])[:3],
            "proposals": ov.get("proposals") if ov.get("proposals") is not None else q.get("proposals", []),
        })

    # 新しい質問が上
    open_questions.reverse()
    resolved_questions.reverse()

    # 2) 確認してほしいこと
    highlights: list[dict] = []
    for h in curated_highlights:
        highlights.append({
            "id": h["id"],
            "date": h.get("date", ""),
            "title": h["title"],
            "summary": h.get("summary", ""),
            "links": h.get("links", []),
        })
    for s in sessions:
        for c in s.get("confirms", []):
            highlights.append({
                "id": c["id"],
                "date": s["date"],
                "title": c["title"],
                "summary": c.get("why", ""),
                "links": c.get("links", []),
            })
    cards_by_date: dict[str, list[str]] = {}
    added_pairs: list[tuple[str, str]] = []
    for s in reversed(sessions):  # 古い回から順に並べる
        added_pairs.extend((s["date"], cid) for cid in s.get("addedCards", []))
    # LOG の書き方が違って拾えない過去のカードは、digest.json の addedCardsExtra（日付→カードID）で補う
    for date, ids in (d.get("addedCardsExtra") or {}).items():
        added_pairs.extend((date, cid) for cid in ids)
    for date, cid in added_pairs:
        if known_card_ids is not None and cid not in known_card_ids:
            continue
        day = cards_by_date.setdefault(date, [])
        if cid not in day:
            day.append(cid)
    for date, ids in cards_by_date.items():
        newest_first = list(reversed(ids))
        highlights.append({
            # id は日付だけ（同じ日にカードが増えても同じ1件）。画面は「確認した」ときのカードの一覧を覚えておき、
            # あとで増えた分だけを「新しく N枚」として未確認に戻す（static/ai-idle-work/app.js）
            "id": f"cards:{date}",
            "date": date,
            "title": f"AIが足したカード {len(ids)}枚",
            "summary": "まとめて開いて、問題文と解説に違和感が無いかをざっと見てください（新しい順に出ます。全部を解く必要はありません）。",
            "cardIds": newest_first,
            "links": [{"label": f"{len(ids)}枚をまとめて開く", "href": "../?cardIds=" + ",".join(newest_first) + "#study"}],
        })
    highlights.sort(key=lambda x: x.get("date", ""), reverse=True)
    return open_questions, resolved_questions, highlights, []


def build_report(idle_dir: Path = IDLE_DIR) -> dict:
    log_text = (idle_dir / "LOG.md").read_text(encoding="utf-8")
    tasks_text = (idle_dir / "TASKS.md").read_text(encoding="utf-8")
    digest_file = idle_dir / "digest.json"
    digest = json.loads(digest_file.read_text(encoding="utf-8")) if digest_file.is_file() else None

    sessions, questions = parse_log(log_text)
    tasks = parse_tasks(tasks_text)
    proposals = parse_proposals(idle_dir)
    known_card_ids = None
    if CARDS_PATH.is_file():
        known_card_ids = {c["id"] for c in json.loads(CARDS_PATH.read_text(encoding="utf-8")).get("items", [])}
    open_questions, resolved_questions, highlights, minor_changes = apply_digest(sessions, questions, digest, known_card_ids)

    latest_date = sessions[0]["date"] if sessions else ""
    active_tasks = [t for t in tasks if t.get("active")]
    total_changes = sum(len(s["changes"]) for s in sessions)

    return {
        "schemaVersion": "gyousei-ai-idle-work-report@3",
        "generatedFrom": ["docs/ai-idle-work/LOG.md", "docs/ai-idle-work/TASKS.md", "docs/ai-idle-work/digest.json"],
        "latestDate": latest_date,
        "summary": {
            "sessionCount": len(sessions),
            "changeCount": total_changes,
            "highlightCount": len(highlights),
            "minorCount": len(minor_changes),
            "questionCount": len(open_questions),
            "resolvedQuestionCount": len(resolved_questions),
            "activeTasks": [_shorten_active_task(t["code"], t["active"]) for t in active_tasks],
        },
        "openQuestions": open_questions,
        "resolvedQuestions": resolved_questions,
        "highlights": highlights,
        "minorChanges": minor_changes,
        "questions": questions,
        "sessions": sessions,
        "tasks": tasks,
        "proposals": proposals,
    }


def format_json(data: dict) -> str:
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def main(argv: list[str] | None = None) -> int:
    args = argv if argv is not None else sys.argv[1:]
    report = build_report()
    text = format_json(report)
    current = OUT_PATH.read_text(encoding="utf-8") if OUT_PATH.is_file() else ""

    if "--write" in args:
        OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        OUT_PATH.write_text(text, encoding="utf-8")
        s = report["summary"]
        print(
            f"wrote {OUT_PATH} "
            f"(open_q={s['questionCount']}, resolved_q={s['resolvedQuestionCount']}, "
            f"highlights={s['highlightCount']}, minor={s['minorCount']}, sessions={s['sessionCount']})"
        )
        return 0

    if current == text:
        print("unchanged")
        return 0

    print("differs (use --write)")
    return 1 if "--check" in args else 0


if __name__ == "__main__":
    raise SystemExit(main())
