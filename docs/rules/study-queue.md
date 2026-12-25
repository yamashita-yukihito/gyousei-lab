# 7.1 「今日の学習」キューとAnki書き出し

> AGENTS.md から分けた機能別の決まり（2026-11-12。毎回の読み込みを減らすため）。**AGENTS.md と同じ効力を持つ正本**で、決まりの中身と節番号は分ける前のまま。この機能の決まりを足す・直すときは、このファイルに書く。

### 7.1 「今日の学習」キューとAnki書き出し（2026-08-05に追加）

理由と実装の細部は `study_queue.py` の先頭に書いてある。ここには崩してはいけない決まりだけを置く。

- **FSRSの状態を保存しない。** `card_attempts` と `card_marks` から毎回導出する（schemaを足さない）。
  そのため `fsrs` の版を固定し（`requirements-runtime.txt`・`SUPPORTED_FSRS`。違えば `SchedulerVersionError`）、
  `enable_fuzzing` を切り、パラメータは既定値のまま使う（最適化は回答が1000件ほど溜まるまで走らせない）。
- **FSRSの `Card()` は、番号を渡して作る（`_new_fsrs_card`）。** 番号なしだと部品が1枚ごとに1ミリ秒待ち、Background のサービスでは約60ミリ秒に延びて、
  解いた枚数ぶん積み重なる（211枚で13秒。2026-12-25に利用者の了承で直した。`test_fsrs_cards_are_made_without_waiting`）。
- `fsrs` は `pip install --user --break-system-packages` で入れた（`~/Library/Python/3.12/lib/python/site-packages`）。
  venvへ移すならplistの `ProgramArguments` を、リポジトリ側とインストール済みの両方で直す。
- **時刻は `created_at_server`、並びは `ORDER BY created_at_server, id`。** `answered_at_client` は表示と所要時間の分析だけに使う
  （端末の時計で並べると、誤った期日を例外も出さずに作る）。
- **`maximum_interval` は、その回答の時点から `EXAM_AT`（試験終了時刻。2026-11-09に令和9年度の見込み 2027-11-14 16:00 JST へ切り替えた）までの日数。**
  画面を開いた時刻では決めない。最後に `EXAM_AT` でも切る。**上限を外さない。**
- **新規には別枠の上限（`newLimit`）を置く。** 期日の来た復習は全部出す。「1日の量」の既定は軽め（新規6・合計20）、
  「追い込み」は新規30・合計120。既定を大きい数へ戻さない。
- **新規は科目ごとにまとめて出す**（`NEW_CARD_SUBJECT_ORDER`：民法→行政法→基礎知識→憲法→商法・会社法→基礎法学）。
  科目の中はカードの並びのまま。**復習は科目を問わず期日の古い順。** カードの先頭に「はじめて」「復習」を出す（`items[].state`）。
- デッキ単位のリセットは同じデッキのものだけを見る。
- **キューは画面の絞り込み（科目・分野・種類・検索語）を通したカードから組む。** プログラムから絞り込みを変えたとき
  （`value` の代入はイベントが出ない）も組み直す。取得は通し番号で最新の応答だけを採る（`TodayQueueRequestOrderTest`）。
  サーバー側の検索は画面の `normalizeText()`・`studySearchHaystack()` と揃える（`StudySearchParityTest`）。
- **回答後はFSRSの4段階を直接選ばせる**（2026-08-05に利用者が決定）。聞くのは「どれだけ苦労して思い出したか」：
  1 わからなかった／2 かなり迷った／3 普通にわかった／4 即答できた（キー1〜4）。
  誤答は選ばせず自動で Again。選ばなければ Good（画面にもそう書く）。
  各ボタンの次回間隔（`GET /api/rating-preview`）は、履歴から再生した実体を複製して1手進めて出す。
  保存は `card_marks`（`action='confidence'`、again/hard/good/easy）。**新しく書けるのは4評価だけ。**
- 2026-08-05より前の sure/likely/guess は読むだけ。**guess（まぐれ当たり）→Again、likely/sure→Good。**
  Hard・Easyへ寄せない（Againだけが「思い出せなかった」で、取り違えると間隔が桁で狂う）。
- 自信度は「次にいつ出すか」にだけ効かせ、出題対象の判定には効かせない。
- **高速○×（`rapid`）は期日を動かさない**（`MODES_OUTSIDE_SCHEDULE`）。履歴と `card_attempts.mode` への記録は続ける。
- **`learningType`（memorize／understand）に既定値を置かない。** 書いていなければ `validate_card` もbundleも落とし、
  実行時も種類の指定と無関係に409で止める。画面からは書き換えさせない。別アプリへ分けず、画面の「カードの種類」で絞る。
  - memorize＝覚えていないと解けない（数字・どこへ誰に・列挙・分類・義務か努力義務か・判例の結論そのもの）。
  - understand＝趣旨や判断枠組みから導ける。**迷ったら understand。** ただし商法は §5.4 のとおり memorize。
- 使い方の説明の正本は `static/study-guide.html`（人間向け）。仕組みを変えたらここも直す。件数はAPIから読ませ、HTMLへ焼き込まない。
- **Anki書き出しはタブ区切りテキスト（apkgにしない）。** 表はA・B1・B2・Cで**答えを出さない**。裏が正誤と解説。
  本文は `html.escape()`（`#html:true` のため）、6列すべてを `_tsv_cell()` に通し、装飾記法は外す（`tests/test_anki_export.py`）。

### 参考：仕組みの説明（2026-12-17に README.md から移した）

> README を短くするために、人間向けの説明をそのまま移した。決まりは上の箇条書きが正本。

#### 今日の学習（間隔反復）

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

使い方の説明は`/services/gyousei-lab/study-guide.html`、得点設計は
`/services/gyousei-lab/score-plan.html`が正本です。

`authoring/tools/anki_export.py`はカードをAnki用のタブ区切りテキストへ
書き出します。表はA・B1・B2・C、裏が正誤と解説で、**表に答えは出しません。**

#### 習得済みと「絶対覚えた」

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

#### 弱点分析snapshotの生成:

```bash
cd ~/dev/yuki-services/apps/gyousei-lab
PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/python3.12 weakness_analysis.py
```
