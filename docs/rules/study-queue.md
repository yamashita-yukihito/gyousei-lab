# 7.1 「今日の学習」キューとAnki書き出し

> AGENTS.md から分けた機能別の決まり（2026-11-12。毎回の読み込みを減らすため）。**AGENTS.md と同じ効力を持つ正本**で、決まりの中身と節番号は分ける前のまま。この機能の決まりを足す・直すときは、このファイルに書く。

### 7.1 「今日の学習」キューとAnki書き出し（2026-08-05に追加）

理由と実装の細部は `study_queue.py` の先頭に書いてある。ここには崩してはいけない決まりだけを置く。

- **FSRSの状態を保存しない。** `card_attempts` と `card_marks` から毎回導出する（schemaを足さない）。
  そのため `fsrs` の版を固定し（`requirements-runtime.txt`・`SUPPORTED_FSRS`。違えば `SchedulerVersionError`）、
  `enable_fuzzing` を切り、パラメータは既定値のまま使う（最適化は回答が1000件ほど溜まるまで走らせない）。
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
