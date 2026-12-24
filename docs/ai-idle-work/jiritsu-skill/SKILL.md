---
name: jiritsu
description: 行政書士ラボ（gyousei-lab）の自律作業を、止める・再開する・状況を見る
argument-hint: "[stop | start 期限 | 空なら状況]"
disable-model-invocation: true
allowed-tools: Bash(~/.local/bin/jiritsu *) Bash(~/.local/bin/jiritsu) CronList CronCreate CronDelete
---

# 行政書士ラボの自律作業を、止める・再開する・状況を見る

利用者の指示：「$ARGUMENTS」（空なら「状況を見る」。ふつうの言葉で書いてあれば、下の3つのどれかに読み替える。`/jiritsu` ではなく言葉で頼まれてこの文書を開いたときは、その言葉を指示とみなす）

作業場所は `~/dev/yuki-services/apps/gyousei-lab`。どのプロジェクトのセッションで打たれてもよい。
合図の読み書きは `~/.local/bin/jiritsu`（中身はこのリポジトリの `scripts/jiritsu.py`）。返事は日本語で、短く書く。
CronList・CronCreate・CronDelete が見えないときは、ToolSearch の `select:CronList,CronCreate,CronDelete` で読み込む。

## 状況を見る（空・status）

`~/.local/bin/jiritsu` を流し、CronList でこのセッションに「放置用の予約：gyousei-lab」があるかを見て、2〜4行で答える。

## 止める（stop・止めて・停止）

1. すぐに `~/.local/bin/jiritsu stop` を流し、CronList で「放置用の予約：gyousei-lab」を探して CronDelete で消す。
2. **このセッションが自律作業をしていなければ、ここで終わり。** 「合図を出した。自律作業のセッションは次の区切りで止まる（遅くても次の予約が届いたとき。30分ほど）。今すぐ止めたいときは、その画面で Esc」と伝える。
3. このセッションが自律作業の途中なら、新しい作業を始めずに区切る。
   - **書き込みを始めている**（カードや正本を変えた）：検証・コミット・push まで終える。ふつう数分で済む。検証が通らないときは戻さず、コミットもせず、何が残っているかを LOG に書いて利用者に知らせる。
   - **まだ何も変えていない**（調べもの・下書きだけ）：分かったことと下書きの場所を、LOG の「次の回はここから」に書く。
4. LOG.md に回の記録を書き、TASKS.md の作業中の印を外し、まとめページを作り直して、コミット・push する。
5. 利用者へ：どこまで終わったか、次に何をするか、再開は `/jiritsu start` だと伝える。

## 再開する・始める（start・再開・始めて）

1. 期限を決める。指示にあれば「2026-12-31 12:00」の形に直す。無ければ、前の期限がまだ先ならそのまま使う。過ぎていたら、いつまでにするかを1回だけ聞く。
2. `~/.local/bin/jiritsu start "2026-12-31 12:00"`（前の期限のままなら、期限を付けない）。
3. CronList に「放置用の予約：gyousei-lab」が残っていれば CronDelete で消す。それから CronCreate で入れ直す：`cron` は `7,27,47 * * * *`、`recurring` は true、`prompt` は `~/.local/bin/jiritsu prompt` の出力をそのまま。
4. 期限・次に予約が届く時刻・止め方（`/jiritsu stop`）を2〜3行で伝える。このセッションを開いたままにしておくこと（閉じている間は予約が届かない）も添える。
5. 続けて、`docs/ai-idle-work/RUN.md` の手順で1回目を始める。作業場所が違うセッションなら、`cd` してから進める。
   ただし、前の担当が別のセッションで、TASKS.md に作業中の印が残っているときは、すぐには始めず、次の予約で始める（前のセッションが区切る時間をあける）。

- 追加の使用量（extra usage）が有効だと、上限のあとも課金で続く。無効なことは 2026-12-24 に利用者が確かめた。変えたという話が無ければ、聞き直さない。
- 利用上限のリセットは、利用者だけが行う。
