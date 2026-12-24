"""暗記クイズ（static/tools/）のセットのページを、static/tools/data/<セット>.json から書き出す。

使い方:
  /opt/homebrew/bin/python3.12 scripts/tools_quiz/build.py          … 検査だけ
  /opt/homebrew/bin/python3.12 scripts/tools_quiz/build.py --write  … 検査して static/tools/<セット>.html を書く

問題の正本は data/<セット>.json。choices の1つ目が正解（画面では左右をランダムに入れ替える）。
news（任意）は問題文の下に出す「ひとこと」（装飾を外して40字以内。カードと同じ装飾記法が使える。ニュースに詳しい人がピンとくる短い一言。日付や「衆議院の首相指名」のような重い語を並べない。答えが分かってもよい）。
refs は「令和4年問6」の形で、simple-rules/exam-links.json にある問番号だけを使う。
画面の動きは quiz-engine.js / quiz-engine.css の1か所だけに持つ。変えたら VERSION を上げて書き出し直す。
data/*.json は毎回確かめてから読む（no-cache）ので、問題を足すだけなら VERSION は上げなくてよい。
"""
import html
import json
import re
import sys
from pathlib import Path

APP = Path(__file__).resolve().parents[2]
TOOLS = APP / "static" / "tools"
VERSION = "20261225-1"
MARKUP = re.compile(r"(\*\*[^*\n]+\*\*|__[^_\n]+__|==[^=\n]+==|!![^!\n]+!!|%%[^%\n]+%%|@@[^@\n]+@@)")
REF = re.compile(r"^(平成|令和)(元|\d+)年問\d+")


def check(name: str, data: dict, links: dict) -> list[str]:
    errors = []
    for key in ("title", "lead", "minimal", "questions"):
        if not data.get(key):
            errors.append(f"{name}: {key} がない")
    seen = set()
    for q in data.get("questions", []):
        qid = q.get("id")
        if not qid or qid in seen:
            errors.append(f"{name}: id が無いか重複 {qid}")
        seen.add(qid)
        news = q.get("news")
        if news is not None:
            plain = MARKUP.sub(lambda m: m.group(0)[2:-2], news) if isinstance(news, str) else ""
            if not plain.strip() or len(plain) > 40:
                errors.append(f"{name}:{qid} news は装飾を外して40字以内の短い一言")
            if any(mark in plain for mark in ("**", "__", "==", "!!", "%%", "@@")):
                errors.append(f"{name}:{qid} news の装飾が閉じていない")
        if not q.get("q") or not q.get("memo"):
            errors.append(f"{name}:{qid} q か memo がない")
        ch = q.get("choices", [])
        if len(ch) != 2 or len(set(ch)) != 2 or not all(ch):
            errors.append(f"{name}:{qid} choices は異なる2つ")
        for ref in q.get("refs", []):
            m = REF.match(ref)
            if not m or m.group(0) not in links:
                errors.append(f"{name}:{qid} 出典 {ref} が exam-links に無い")
    return errors


def page(name: str, data: dict) -> str:
    e = html.escape
    minimal = "\n".join(f"      <li>{e(x)}</li>" for x in data["minimal"])
    return f"""<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <link rel="icon" type="image/svg+xml" href="../assets/favicons/lab.svg">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{e(data['title'])}</title>
  <link rel="stylesheet" href="quiz-engine.css?v={VERSION}">
</head>
<body>
<!-- scripts/tools_quiz/build.py が data/{name}.json から書き出す。直接編集しない。 -->
<main id="quiz" data-set="data/{name}.json?v={VERSION}" data-store="toolsQuiz:{name}:v1">
  <a class="quiz-back" href="./">← 暗記クイズの一覧</a>
  <h1>{e(data['title'])}</h1>
  <p class="quiz-lead">{e(data['lead'])}</p>
  <div class="quiz-minimal">
    <strong>最低限の考え方</strong>
    <ul>
{minimal}
    </ul>
  </div>
  <details class="quiz-all">
    <summary>答えの一覧（先に読んでから解いてよい）</summary>
    <div class="quiz-table-wrap"><table class="quiz-table">
      <thead><tr><th>分類</th><th>問</th><th>答え</th><th>覚え方</th></tr></thead>
      <tbody id="quiz-list"></tbody>
    </table></div>
  </details>
  <div class="quiz-bar"><span id="quiz-stats"></span><button type="button" id="quiz-reset">記録をリセット</button></div>
  <p class="quiz-keys">答えるとすぐ下に次の問題が出ます。キー 1・2 でも答えられます。</p>
  <div id="quiz-stream" aria-live="polite"></div>
  <dialog id="quiz-detail">
    <h2 id="quiz-detail-title"></h2>
    <div id="quiz-detail-body"></div>
    <button type="button" id="quiz-detail-close">閉じる</button>
  </dialog>
</main>
<script src="quiz-engine.js?v={VERSION}"></script>
<script src="../assets/plain-words.js?v=20261225-8"></script>
</body>
</html>
"""


def main(argv: list[str]) -> int:
    links = json.loads((APP / "static/simple-rules/exam-links.json").read_text(encoding="utf-8"))
    errors, sets = [], []
    for path in sorted((TOOLS / "data").glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        errors += check(path.stem, data, links)
        sets.append((path.stem, data))
        print(f"{path.stem}: {len(data.get('questions', []))}問")
    # quiz2.html・quiz3.html・quiz99.html の「ひとこと」（details/<ページ>-news.json）も同じ基準で見る。
    # あちらは手書きのページで、記法は **太字** ==黄色== !!赤!! だけを要素にする。
    for path in sorted((TOOLS / "details").glob("*-news.json")):
        for qid, news in json.loads(path.read_text(encoding="utf-8")).items():
            plain = MARKUP.sub(lambda m: m.group(0)[2:-2], news)
            if not plain.strip() or len(plain) > 40:
                errors.append(f"{path.name}:{qid} ひとことは装飾を外して40字以内")
            if any(mark in plain for mark in ("**", "__", "==", "!!", "%%", "@@")) or re.search(r"__|%%|@@", news):
                errors.append(f"{path.name}:{qid} ひとことの装飾が閉じていないか、使えない記法")
    for err in errors:
        print("NG", err)
    if errors:
        return 1
    if "--write" in argv:
        for name, data in sets:
            (TOOLS / f"{name}.html").write_text(page(name, data), encoding="utf-8")
            print("書き出し", f"static/tools/{name}.html")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
