# 余ったトークンでの自律作業（入口）

- 作成日: 2026-12-10（利用者の依頼）
- 目的: 利用者がAIをあまり使わなかった週に、余ったトークンでこのラボを少しずつ直す。
  **利用者の確認を最低限にし、AIだけで完了できる作業を進める。**
- 並行して、利用者は令和8年度の本試験の1問ずつ分析を2027年1月末ごろまで続ける（`docs/rules/exam-analysis.md`）。
  こちらの作業はそれと**ぶつからない範囲**でだけ行う。

このフォルダの3つのファイル：

| ファイル | 中身 |
|---|---|
| `README.md`（これ） | 起動のしかた、動き方、やってはいけないこと |
| `TASKS.md` | 作業の一覧（AIだけで完了できる／案まで作って利用者が1回選ぶ／やらない） |
| `LOG.md` | 1回ごとの記録と、次の回がどこから始めるか（引き継ぎメモ） |

## 1. 利用者が起動するとき

残量は次で見る（2026-12-10に確認）。

- **Claude**：Claude Code の対話画面で `/usage`。コマンドラインからは取れない（`claude --help` に該当するコマンドが無い）。
- **Google AI Pro**：ターミナルで `agy usage`（Antigravity CLI）。「Gemini Models」と「Claude and GPT models」の2つの枠が、週と5時間ごとに出る。
  **Antigravity からは Claude Opus 5.5 も選べ、こちらはGoogle側の枠を使う**（`agy models` に `claude-opus-5-5-high` がある）。

起動の例（どちらもこのディレクトリで）：

```bash
cd ~/dev/yuki-services/apps/gyousei-lab

# Claude Code（Claudeの枠を使う）
claude --model opus --effort high "docs/ai-idle-work/README.md を読んで、余りトークンの自律作業を進めて"

# Antigravity で Opus（Googleの「Claude and GPT models」枠を使う）
agy --model claude-opus-5-5-high -i "AGENTS.md と docs/ai-idle-work/README.md を最初に読んで、余りトークンの自律作業を進めて"

# Antigravity で Gemini 4 Neon（Googleの「Gemini Models」枠を使う。Opusと同じ範囲。§3）
agy --model gemini-4-neon-high -i "AGENTS.md と docs/ai-idle-work/README.md を最初に読んで、余りトークンの自律作業を進めて"
```

Antigravity が `AGENTS.md` を自動で読むかは確かめていないので、起動文で読ませる。
許可の確認を減らすモード（Claude Code の `--permission-mode`、agy の `--mode`）は利用者が選ぶ。この文書では指定しない。

## 2. AIの動き方

1. **最初に確かめる。**
   - `pwd`、`git status`、`git log --oneline -5`。
   - **作業ツリーに未コミットの差分があれば、利用者か別のAIが作業中である。** その差分があるファイルには触らない。
     `content/explanation_cards.json`・`static/assets/` の下・`static/exam-analysis-2026/` に差分があるときは、本試験の分析と重なるので、
     その回は **読み取りだけの作業（調査・計測・LOGへの記録）** にする。
   - `LOG.md` の最後の回の「次の回はここから」を読む。
2. **`TASKS.md` の「A」から、上から順に1つ選ぶ。** 前の回の続きがあればそれを優先する。
   **2つのセッション（Claude Code と Antigravity など）が同時に動くことがある**（2026-12-10に実際に起きた）。
   選んだ項目の見出しに `【作業中 モデル名 YYYY-MM-DD HH:MM】` を付けてコミット・pushしてから始め、終えたら外す。
   ほかのセッションの `【作業中 …】` が付いた項目と、そのセッションが触っているファイルには手を出さない
   （付けてから12時間以上たっていて、`LOG.md` にもその後の記録が無ければ、止まったものとみなして引き継いでよい）。
3. **小さく区切って進める。** 1区切り（例：カード20枚、1ページ、1スクリプト）ごとに、
   検証 → コミット → `LOG.md` に追記 → `scripts/build_idle_work_report.py --write` でまとめページを更新 → コミット、まで終えてから次へ進む。トークンがいつ切れてもよい形にする。
   **コミットの直前にも `git status` を見直し、自分が触っていないファイルに差分が増えていたら（途中で利用者が別の作業を始めた）、その回はそこで止めて `LOG.md` に書く。**
4. **利用者に質問しない。** 迷ったら「やらない」側に倒し、`LOG.md` の「利用者に聞きたいこと」に書く。
5. 区切りごとの検証は `AGENTS.md` §7 の基本確認（全テスト、`node --check`、`/health`）。
   カードを直したら `AGENTS.md` §5 の「カードを足す・直すときの確認表」を全部通す。
6. **コミットとpush**：グローバルの決まりどおり、自分が変えたファイルだけを名前で `git add` してコミットし、pushしてよい。
   ただし**このリポジトリはpublic**なので、push前に §4 の確認をする。

## 3. モデルごとに任せる範囲

- **Opus 5.5 と Gemini 4 Neon は同じ扱い**（2026-12-10に利用者が決定。「Neonはハルシネーション率が下がったので、法律の中身も触らせてよい。同じ条件でいい」）。
  どちらも `TASKS.md` の全部を進めてよい。
- 以前このMacのGemini（Neonより前の版）は、存在しない問IDや原文と一致しない引用を返した（2026-10-28）。Neonにはこの制限を当てはめない。
  ただし、どのモデルでも、条文・判例・過去問の引用は元のファイルやe-Govと照合してから書く、という決まりは同じ（§4）。

## 4. やってはいけないこと（安全線）

- **令和8年度の問題文を、Git管理のファイルへ入れない。** リポジトリはpublic。原文は非公開の書き起こしと⑤の出典の記録にだけ置く（`AGENTS.md` §5.3。2026-12-10のコミット `edf197a` がこの漏れの後始末だった）。
  **push前に `git diff origin/main --stat` と差分本文を見て、令和8年度の肢の文、秘密、接続先、個人の情報が入っていないことを確かめる。**
- **`static/` は保存した瞬間に本番へ出る**（nginxが直接配信）。試作や途中のファイルを置かない。JS・CSSを変えたら `APP_VERSION` とクエリ版も上げる（§7）。
- **`server.py`・nginx・launchd・サービスの再起動は対象外。** `server.py` を変えると再起動が要り、グローバルの決まり（再起動は依頼されたときだけ）とぶつかる。直したほうがよいものは `LOG.md` に書くだけにする。
  bundleの作り直しと差し替え（`AGENTS.md` §5・§6）は、カードを直す作業の一部なのでしてよい。
- **`production.sqlite3` と回答履歴には書き込まない。** 画面の確認は `AGENTS.md` §7 のとおり、POSTを止めるか別ポート・一時DBで行う。
- **○×（`correct`）を裏返す、条文・判例の結論を変える、Aを差し替える変更は、自律では確定しない。** e-Govで確かめたうえで `LOG.md` の「利用者に聞きたいこと」へ書くだけにする。
  誤字・表示の崩れ・古い日付や件数・明らかな書き写しの誤りは直してよい。
- **本試験の分析（`analysis.json` の `questions`、書き起こし、まだの問）は進めない。** 利用者の写真と考え方が要る。
- **`AGENTS.md` で「蒸し返さない」と書かれた判断**（§4.1、§5.4、⑤の `choiceId`、rawId の扱いなど）に触れない。カードを減らさない（bundleの `--allow-shrink` を使わない）。
- ファイルを消すときは `rm` ではなく `trash`。実行時データ（`~/.local/share/yuki-services/gyousei-lab/`）のファイルは消さない。
- 消費のためだけの変更（文体の好みでの書き換え、中身の変わらない整形）をしない。点検して何も見つからなければ、見つからなかったと書く。それも成果である。

## 5. 残作業の正本との関係

- 利用者の残作業の正本は、これまでどおり `static/exam-analysis-2026/analysis.json` の `backlog` と各問の `status: "memo"`（`AGENTS.md` §1）。
  `TASKS.md` はそこから**AIだけで進められるもの**を選んで並べ、`kind` の名前で指すだけにする（本文を写さない）。
- backlogの項目を全部終えたら、同じ作業で `analysis.json` のその項目を `done` にし、何をしたかを末尾に書き足す。一部だけ終えたら、本文の該当箇所に「→YYYY-MM-DD 済み」を足す。
- 新しく見つけた「AIだけでできる作業」は `TASKS.md` へ、「利用者が決めないと進まない作業」はbacklogへ足す。

## 6. 補助ツール

- **カードと補助ファイルのずれ・漏れ候補の確認**（`scripts/check_card_sync.py`、読み取り専用）：
  本試験の分析や自律作業でカードを足した・直した直後に、確認表の漏れや既存テストが見ない箇所（`analysis.json` の参照切れ、⑥の装飾記法漏れ、`card-a-role`・`MEMORIZE_ONLY`・⑤の×の肢の印の候補など）を1本で確かめる。

```bash
# 全体のずれと漏れ候補を一覧表示（エラーがあれば終了コード1）
PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/python3.12 scripts/check_card_sync.py --strict

# 特定のカード1枚（または複数枚）の確認表だけを表示
PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/python3.12 scripts/check_card_sync.py --card <カードID>
```

- **`cards_by_slot.json` の再生成**（`scripts/question_slots/build_cards_by_slot.py`）：
  頻出度監査正本を更新したあと、`build_cards_by_slot.py --write` と `build.py --write` を順に流す。
- **自律作業のまとめページの更新**（`scripts/build_idle_work_report.py`）：
  `LOG.md`・`TASKS.md`・`PROPOSAL_*.md` を更新したら、`PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/python3.12 scripts/build_idle_work_report.py --write` で `static/ai-idle-work/report.json` を書き出す。画面は `/services/gyousei-lab/ai-idle-work/`。
  `docs/ai-idle-work/digest.json` は回答済み質問の整理と過去の変更の短い要約を持つ任意ファイル。新しく `LOG.md` に足した変更や質問は、`digest.json` を触らなくても自動で先頭へ短く表示される。
