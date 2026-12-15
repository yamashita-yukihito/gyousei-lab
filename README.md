# 行政書士 過去問ラボ

過去問、学習カード、記述式、AI監査結果、類似問題候補を確認し、
回答履歴と類似問題の整理結果をMac内のSQLiteへ保存するLAN内サービスです。
利用者は1人で、実際の回答履歴を使って科目別・全分野頻出・苦手・分野横断の
教材を育てます。主役は○×学習カードで、過去問は本番での聞かれ方を確かめる
ための参照用です。

## 今の状態（2026-11-17時点）

- 令和8年度（2026-11-08）は受験済み。次の目標は令和9年度（2027-11-14見込み）で、
  計画の正本は `static/plan-2027.html`。
- 進行中の作業は、令和8年度の本試験の1問ずつ分析（`static/exam-analysis-2026/`。
  決まりは `docs/rules/exam-analysis.md`）。どこまで済んだかは `analysis.json` の `questions` で確かめる。
- 残作業（利用者が「あとでやる」と決めた作業）の正本は、`static/exam-analysis-2026/analysis.json` の
  `backlog` と、各問の `actions` の `status: "memo"`。画面は本試験の分析ページの「作業メモ」欄。
- `HANDOFF.md` と `ARCHITECTURE.md` の本文には、2026年8月時点の件数や、令和8年度の試験までの計画が残っている。
  今の件数は `content/explanation_cards.json`、稼働中のbundleは `/health` で確かめる。

## AI向けドキュメント

毎回読むのは `AGENTS.md`（自動で読み込まれる）とこのREADMEだけ。ほかは、その作業に関わる節だけ読む
（どの作業でどれを読むかは `AGENTS.md` §1 と §5 の表）。

- `AGENTS.md`: 毎回守る作業ルールの正本
- `docs/rules/`: 機能別の決まり（AGENTS.md から分けた正本。触る機能のファイルだけ読む。一覧は AGENTS.md §5 の表）
- `CLAUDE.md`: `AGENTS.md`へのシンボリックリンク
- `ARCHITECTURE.md`: AI向けの全体構成・データフロー・APIの一覧。§11のロードマップは令和8年度の試験までの計画で、終わっている
- `HANDOFF.md`: VPS版からの経緯、現行仕様、問題追加ルール、既知の課題。冒頭の日付つきの追記は作業の記録
- `authoring/README.md`: 問題取得、頻出度・類似候補、bundle生成

人間向けの全体構成図は、ラボ内の
`/services/gyousei-lab/architecture.html` で確認できます。

## Macでの配置

- ソース: `~/dev/yuki-services/apps/gyousei-lab/`
- 問題バンドル・回答履歴: `~/.local/share/yuki-services/gyousei-lab/`
- 非公開編集データ: `~/.local/share/yuki-services/gyousei-lab/authoring/`
- ログ: `~/Library/Logs/yuki-services/gyousei-lab/`
- URL: `http://192.168.10.102:8080/services/gyousei-lab/`
- API待受: `127.0.0.1:8817`

静的UIはnginxが直接配信し、`/services/gyousei-lab/api/`だけを
Python製APIへ転送します。APIは標準ライブラリで動き、外部パッケージは「今日の学習」が使う
py-fsrs だけです（版は `requirements-runtime.txt` で固定し、Homebrew の python3.12 の `--user` へ入れる）。
仮想環境は必要ありません。

## データ

`gyousei-production.json`は問題・解説・AI監査・類似候補を含むリリース済み
読み取り専用バンドルです。`production.sqlite3`は回答履歴、学習カード履歴、
類似問題の判断を保存します。

直近10年の過去問は全6科目569問を掲載しています。○×学習カードも
全6科目439件がそろいました（行政法186、基礎知識49、民法114、憲法49、
商法・会社法28、基礎法学13）。学習カードには、そのカードの過去の正解回数・
不正解回数と、元になった過去問へのリンクを問題文の前に表示します。

頻出度監査の非公開正本（`curation/card_frequency_2006_2025.json`）はカードと同じ件数で、
ID集合が一致しています。`tests/test_card_frequency_audit.py` がこの一致とラベルの整合を見張っています。
集計範囲は平成18年度〜令和8年度です（令和8年度は本試験の分析を終えた問まで。AGENTS.md §5.3）。
カードを足した経緯は `HANDOFF.md` 冒頭の日付つきの追記と `docs/CARD_GAP_*.md` にあります。

回答後は、正しい形での覚え方、普通の解説、深掘り、常識力に加えて、
⑤実際の肢、⑥似た制度・他分野との違い、⑦法律ごとの結論くらべを出します。
⑦は行政手続法・行政不服審査法・行政事件訴訟法の三法比較だけでなく、
民法と商法、民法と国家賠償法のように科目をまたぐ比較も置いています。

## 今日の学習（間隔反復）

出題範囲を「今日の学習」にすると、`py-fsrs`（FSRSの公式Python実装）が
その日に解くべきカードを並べます。**FSRSの状態を保存するテーブルは作らず、
`card_attempts`と`card_marks`から毎回導出します。** 次の間隔は次の受験日
（`study_queue.py` の `EXAM_AT`。2026-11-09に令和9年度の見込み
2027年11月14日16時へ切り替えた）までの残り日数で頭打ちにするので、直前期は自動的に
総ざらいになります。

回答後は「どれだけ苦労して思い出したか」を4段階（1 わからなかった／
2 かなり迷った／3 普通にわかった／4 即答できた）で選びます。各ボタンには
次回間隔の目安が出ます。誤答は自動で「わからなかった」になります。
高速○×の回答は履歴に残りますが、期日は動かしません。

カードは`learningType`で**暗記もの311枚／理解もの128枚**に分けてあります。
別アプリへは分けず、同じデッキ・同じ回答履歴のまま画面の「カードの種類」で
絞ります。時間が取れない時期は暗記ものだけを回す使い方です。

使い方の説明は`/services/gyousei-lab/study-guide.html`、得点設計は
`/services/gyousei-lab/score-plan.html`が正本です。

`authoring/tools/anki_export.py`はカードをAnki用のタブ区切りテキストへ
書き出します。表はA・B1・B2・C、裏が正誤と解説で、**表に答えは出しません。**

## 習得済みと「絶対覚えた」

出題から外す仕組みは2層あります。「習得済み」は正解が不正解より3回多く
なると自動で付き、「絶対覚えた」は自分で押したときだけ付きます。どちらも
通常の「おまかせ」と「苦手・要観察」から外れますが、**「全問題を出す」と「卒業済みだけ」には
含めます。** 「絶対覚えた」は全リセットでは消えません。どちらも「卒業済みだけ」
の一覧から解除でき、解除しても過去の回答と卒業した回数は残ります。

`weakness-latest.json`は、`production.sqlite3`を読み取り専用で集計した
非公開の弱点分析snapshotです。同じカードIDの全回答を使い、`answerRevision`は
回答時の版の記録だけに残します。回答履歴そのものは変更しません。学習画面の「苦手・要観察」はこのsnapshotの
安全な公開projectionを使い、回答保存後に最新snapshotも自動更新します。
「回復中」は直近2回連続正解の状態として記録しますが、苦手ビューからは外します。

`all-subject-inventory.json`は、全分野20年分について「問題」「通常5肢」
「安全な○×候補」「多肢選択」「記述」を区別した、本文を含まない集計です。

ソースコードと実行時データを混在させないでください。バンドルやSQLiteを
Gitへ追加しません。

## 確認

```bash
cd ~/dev/yuki-services/apps/gyousei-lab
PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/python3.12 -m unittest discover -s tests -v
/opt/homebrew/bin/node --check static/app.js
curl http://127.0.0.1:8817/health
```

弱点分析snapshotの生成:

```bash
cd ~/dev/yuki-services/apps/gyousei-lab
PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/python3.12 weakness_analysis.py
```

## 移行記録

採用・除外したものと検証結果は`docs/migration.md`を参照してください。
