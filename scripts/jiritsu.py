#!/opt/homebrew/bin/python3.12
"""自律作業（Claude の放置用）を止める・再開する合図。

  jiritsu                いまの状態を見る
  jiritsu stop           止める。動いているセッションは、次の区切りで止まる
  jiritsu start [期限]    動かす。期限は「2026-12-31 12:00」「12/31 12:00」「17:00」。省くと前の期限のまま
  jiritsu check          予約が届いたときに AI が見る1行（RUN / PAUSED / OTHER / EXPIRED）
  jiritsu prompt         予約（CronCreate）に入れる文面

合図はファイル1つで、Git の外に置く。最後に start したセッションだけが担当で、前のセッションに残った予約は OTHER を見て自分で消える。
作業そのものを始めるのは Claude Code なので、
再開は Claude Code で `/jiritsu start` と打つ（合図と予約の両方が入る）。説明は docs/ai-idle-work/README.md の §7。
"""
from __future__ import annotations

import json
import os
import re
import sys
from datetime import datetime, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
STATE = Path(os.environ.get("JIRITSU_STATE") or
             Path.home() / ".local/share/yuki-services/gyousei-lab/authoring/idle_work/jiritsu_state.json")
FORM = "%Y-%m-%d %H:%M"
MAX_DAYS = 30  # 繰り返しの予約は30日で自動的に消える
SESSION = os.environ.get("CLAUDE_CODE_SESSION_ID")  # Claude Code の中だけにある（ターミナルでは None）
PROMPT = """【放置用の予約：gyousei-lab の自律作業】
作業場所は ~/dev/yuki-services/apps/gyousei-lab。まず `~/.local/bin/jiritsu check` を流し、出た合図のとおりにする。
- RUN：docs/ai-idle-work/RUN.md を読み、その手順で1作業だけ進めてターンを終える。
- PAUSED・OTHER：利用者が止めている、または別のセッションが引き継いだ。CronList でこの予約を探して CronDelete で消し、新しい作業はせずに終える。
- EXPIRED：RUN.md の「期限が来たとき」のとおりに終える。"""


class Problem(Exception):
    """利用者にそのまま見せる困りごと。"""


def load(path: Path = STATE) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except json.JSONDecodeError:
        raise Problem(f"合図のファイルが壊れている：{path}（jiritsu start で作り直す前に、中を見る）") from None


def save(state: dict, path: Path = STATE) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def parse_deadline(text: str, now: datetime) -> datetime:
    """「2026-12-31 12:00」「12/31 12:00」「17:00」を日時にする。年や日が無ければ、次に来るものとみなす。"""
    t = re.sub(r"(まで|迄)$", "", text.strip().replace("：", ":").replace("　", " ")).strip()
    try:
        if m := re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2}) (\d{1,2}):(\d{2})", t):
            when = datetime(*map(int, m.groups()))
        elif m := re.fullmatch(r"(\d{1,2})/(\d{1,2}) (\d{1,2}):(\d{2})", t):
            when = datetime(now.year, *map(int, m.groups()))
            if when <= now:
                when = when.replace(year=now.year + 1)
        elif m := re.fullmatch(r"(\d{1,2}):(\d{2})", t):
            when = now.replace(hour=int(m[1]), minute=int(m[2]), second=0, microsecond=0)
            if when <= now:
                when += timedelta(days=1)
        else:
            raise ValueError
    except ValueError:
        raise Problem(f"期限を読めない：{text}（例：2026-12-31 12:00、12/31 12:00、17:00）") from None
    if when <= now:
        raise Problem(f"期限が過ぎている：{when:{FORM}}")
    if when - now > timedelta(days=MAX_DAYS):
        raise Problem(f"期限が{MAX_DAYS}日より先：{when:{FORM}}（繰り返しの予約は{MAX_DAYS}日で消える）")
    return when


def left(deadline: datetime, now: datetime) -> str:
    minutes = int((deadline - now).total_seconds() // 60)
    days, hours, minutes = minutes // 1440, minutes % 1440 // 60, minutes % 60
    return "あと" + "".join(f"{n}{u}" for n, u in ((days, "日"), (hours, "時間"), (minutes, "分")) if n) if days or hours or minutes else "あと1分未満"


def deadline_of(state: dict) -> datetime | None:
    return datetime.strptime(state["deadline"], FORM) if state.get("deadline") else None


def put(kind: str, deadline: datetime | None, now: datetime, path: Path, session: str | None) -> dict:
    old = load(path)
    event = {"state": kind, "since": f"{now:{FORM}}", "deadline": f"{deadline:{FORM}}" if deadline else None}
    owner = (session if kind == "running" else None) or old.get("session")  # ターミナルからの切り替えでは、担当を変えない
    state = {**event, "session": owner, "history": (old.get("history", []) + [event])[-50:]}
    save(state, path)
    return state


def check(now: datetime, path: Path = STATE, session: str | None = None) -> str:
    state = load(path)
    if not state:
        return "PAUSED まだ一度も始めていない"
    if state["state"] != "running":
        return f"PAUSED {state['since']} から止めてある"
    owner = state.get("session")
    if owner and session and owner != session:
        return f"OTHER 別のセッション（{owner[:8]}）が {state['since']} に引き継いだ"
    deadline = deadline_of(state)
    if deadline <= now:
        return f"EXPIRED 期限 {deadline:{FORM}} を過ぎた"
    return f"RUN 期限 {deadline:{FORM}}（{left(deadline, now)}）"


def marks() -> list[str]:
    """作業中の印（TASKS.md と REVIEW_FOR_CLAUDE.md）。"""
    found = []
    for name in ("TASKS.md", "REVIEW_FOR_CLAUDE.md"):
        path = REPO / "docs/ai-idle-work" / name
        if path.exists():
            found += re.findall(r"【作業中 [^】]*】", path.read_text(encoding="utf-8"))
    return found


def last_log() -> str:
    path = REPO / "docs/ai-idle-work/LOG.md"
    heads = re.findall(r"^## (.+)$", path.read_text(encoding="utf-8"), re.M) if path.exists() else []
    return heads[-1] if heads else "なし"


def status(now: datetime, path: Path = STATE, session: str | None = None) -> str:
    state = load(path)
    if not state:
        return "自律作業：まだ始めていない\n始める：Claude Code で /jiritsu start 12/31 12:00 のように、期限を付けて打つ"
    running, deadline = state["state"] == "running", deadline_of(state)
    lines = [f"自律作業：{'動作中' if running else '停止中'}（{state['since']} から）"]
    if deadline and deadline > now:
        lines.append(f"期限：{deadline:{FORM}}（{left(deadline, now)}）")
    elif deadline:
        lines.append(f"期限：{deadline:{FORM}}（過ぎている）")
    if running and (owner := state.get("session")):
        lines.append(f"担当：セッション {owner[:8]}" + ("（このセッション）" if owner == session else ""))
    lines.append("作業中の印：" + ("／".join(marks()) or "なし"))
    lines.append(f"最後の記録：{last_log()}")
    if running:
        lines.append("止める：Claude Code で /jiritsu stop（ターミナルなら jiritsu stop）")
    elif deadline and deadline > now:
        lines.append("再開：Claude Code で /jiritsu start（期限を変えるなら /jiritsu start 12/31 12:00）")
    else:
        lines.append("再開：Claude Code で /jiritsu start 12/31 12:00 のように、新しい期限を付けて打つ")
    return "\n".join(lines)


def run(argv: list[str], now: datetime, path: Path = STATE, session: str | None = None) -> str:
    command, rest = (argv[0] if argv else "status"), " ".join(argv[1:])
    if command in ("status", "check", "prompt", "stop") and rest:
        raise Problem(f"余分な文字がある：{rest}")
    if command == "status":
        return status(now, path, session)
    if command == "check":
        return check(now, path, session)
    if command == "prompt":
        return PROMPT
    if command == "stop":
        put("paused", deadline_of(load(path)), now, path, session)
        return "止める合図を出した。動いているセッションがあれば、次の区切りで止まる。\n" + status(now, path, session)
    if command == "start":
        deadline = parse_deadline(rest, now) if rest else deadline_of(load(path))
        if deadline is None or deadline <= now:
            raise Problem("前の期限が無いか、過ぎている。新しい期限を付ける（例：jiritsu start 12/31 12:00）")
        put("running", deadline, now, path, session)
        return (f"動かす合図を出した。期限 {deadline:{FORM}}（{left(deadline, now)}）。\n"
                "合図だけでは始まらない。Claude Code の中で予約（CronCreate）も入れる（/jiritsu start なら両方入る）。")
    raise Problem(f"分からない指示：{command}\n{__doc__.strip()}")


def main() -> int:
    try:
        print(run(sys.argv[1:], datetime.now(), STATE, SESSION))
    except Problem as problem:
        print(problem, file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
