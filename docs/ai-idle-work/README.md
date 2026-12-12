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

## 7. 放置して続けるとき（自動再開）

**2026-12-12に利用者が決定**（「トークン使い切るまでやったら、リセット後にまた自動で再開する機能あるよね？12時間くらい放置するからその間ずっと作業が続くようにできない？」）。
その日の決定は、週の枠は期限まで使ってよい・追加の使用量（extra usage）は無効・範囲はカード作り＋そのほかの作業（案まで）・Claude だけ（Gemini との交代は TASKS の B4 に案として残す）。
**期限は、2026-12-12 12:19ごろに利用者が 2026-12-12 16:00 から 2026-12-16 09:00 へ延ばした**（「トークンリセットしたので続きお願い。16時までの予定だったけど12/16 09:00まで続けて」）。予約を新しい期限の文面で入れ直した（ID a4664da0。古い 48549c80 は消した）。繰り返しの予約は30日で自動的に消えるが、4日なので足りる。

- **Claude Code（ターミナル版）には、使い切ったあと自動で再開する公式の機能は無い**（2026-12-12に確かめた。版 2.1.345）。
  デスクトップアプリに「自動で続ける」チェックができたという記事（[DevX、2026年8月](https://www.devx.com/daily-news/claude-code-adds-automatic-usage-resumption/)）はあるが、公式の文書では確かめられなかった。
- 代わりに、**背景で動いているセッションに、繰り返しの予約（CronCreate。毎時7分・27分・47分）を入れる**。予約は「Claude Code が動いていて手が空いているとき」に届く（[公式の文書](https://code.claude.com/docs/en/scheduled-tasks.md)）。使い切っている間は届いても失敗し、枠が戻ったあとの最初の1回で再開する見込み。
- 分かっている弱点：
  - **上限に達したところでプロセスごと止まった報告がある**（[#80037](https://github.com/anthropics/claude-code/issues/80037)、デスクトップ版 2.1.71）。そうなると予約も消える。新しいセッションで「docs/ai-idle-work/README.md §7 の手順で、放置用の予約を入れて再開して（期限は◯時）」と頼めば戻せる。
  - 予約はセッションの中にだけある（ディスクに残らない）。セッションを終えると消える。
  - **使い切っている間は、予約を消すにも Claude が要る**（[#85292](https://github.com/anthropics/claude-code/issues/85292)）。期限を過ぎても、使い切っていれば予約が残り、次に動けた最初の1回で消える。すぐ止めたいときはジョブごと止める。
  - 週の上限に届くと、週のリセットまで何も進まない（本試験の分析にも使えない）。残量は `/usage`（対話画面）でしか見られない。
  - **追加の使用量が有効だと、上限のあとも従量課金で続くおそれがある。** 有効なら入れない。
- Mac は電源につなぎ、蓋を開けたままにする（2026-12-12はスリープしない設定〔caffeinate〕を確かめた）。
- 入れる前に、2〜3分後に1回だけ届く試験の予約で、届くことを確かめる。
- 予約の文面（期限と決定は、その回に合わせて書き換える）：

```text
【放置用の予約：gyousei-lab の自律作業】
期限：2026-12-16 09:00 JST（2026-12-12 12:19ごろ、利用者が「16時までの予定だったけど12/16 09:00まで続けて」と延長した）。利用者の決定（2026-12-12 04:10ごろ）：週の枠は期限まで使ってよい／追加の使用量（extra usage）は無効／範囲はカード作り＋そのほかの作業（案まで）／Claude だけ（Gemini は使わない）。
作業場所は ~/dev/yuki-services/apps/gyousei-lab。決まりは AGENTS.md と docs/ai-idle-work/README.md（§7 がこの予約の説明）。

毎回この順で進め、1回に1作業（調べた結果カードにしないで終わった作業なら2つまで）でターンを終える。
1. `date` を見る。期限を過ぎていたら、CronList でこの予約を探して CronDelete で消す。LOG.md にまとめを書いてコミット・push し、PushNotification で一言知らせ、利用者向けの最終報告（AGENTS.md §10 の5項目）を書いて終える。新しい作業は始めない。
2. `git status --short` を単独で見て、TASKS.md の「（放置用）」の作業中の印を探す。
   - 印があり、差分がその作業のものなら、前回が途中で切れている。戻さずに先へ進めて仕上げる。カードのスクリプトは二度流さない。docs.py の履歴行と LOG の追記は、git diff に既にあれば飛ばす。⑤の出典と頻度の監査は git の外なので、印に書いた控えと見比べて確かめる。検証が通らなければ戻さず、予約を CronDelete で消し、LOG と PushNotification で知らせて止まる。`--allow-shrink` は付けない。
   - 印が無いのに差分がある、またはほかのセッションの作業中の印があるなら、利用者か別のAIの作業。何も触らず、予約を消し、LOG に書いて止まる。
3. TASKS.md と LOG.md の最後の「次の回はここから」を読み、次の1作業を選ぶ。順番：A9(2b) の詐害行為取消権の残り1枚 → A9(2b) の要確認6論点（1つずつ過去問を読み、2回以上ならカード、足りなければ LOG に回数と出典）→ A7（遺留分は作らない。優先1の論点で2回以上のもの）→ B3 など案までの作業。
4. 選んだ項目に【作業中 Opus 5.5 YYYY-MM-DD HH:MM（放置用）：カードID・控えの名前】を付けてコミット・push してから始める。カードは AGENTS.md §5 の確認表を全部通し、令和8年度の書き起こしと分析も grep する。検証（validate・tests・ship・画面）→ 自分が変えたファイルだけをコミット・push → LOG・TASKS・まとめページ → コミット・push まで終えたら、このターンを終える。
5. してはいけないこと：server.py を変える（B3 は案まで）／B1 に触る（利用者の選択待ち）／API・nginx の再起動／本番 SQLite への書き込み／`--allow-shrink`／サブエージェントを2つ以上同時に使う／利用者に質問する（迷ったら LOG の「利用者に聞きたいこと」へ）。public リポジトリなので、push 前に秘密・接続先・令和8年度の問題文が入っていないことを確かめる。
6. PushNotification は、異常で止まったときと、期限の最後の1回だけ。
```
