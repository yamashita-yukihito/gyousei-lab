# AGENTS.md — gyousei-lab

このファイルが `gyousei-lab` 配下のAI向けルールの正本です。
`CLAUDE.md` はこのファイルへのシンボリックリンクにし、内容を二重管理しません。

## 1. 作業開始時

- ユーザーへの説明は日本語で、簡潔かつ具体的に行う。
- 最初に `pwd` を確認し、`README.md` を読む。**`HANDOFF.md`・`ARCHITECTURE.md`・`docs/migration.md` は毎回は読まない**
  （2026-11-12に利用者の依頼で変更。3つで約9万字あり、毎回読むと重い）。次の作業のときだけ、該当の節を読む。
  - 全体構成・データフロー・APIの一覧・ロードマップを変える → `ARCHITECTURE.md`
  - 問題やカードを足す（「5. 問題追加の正本ルール」）、ソースと永続データの境界・バックアップ（3・3.1）、回答履歴とAPI（7）、既知の注意点（10） → `HANDOFF.md`
  - VPS版からの移行の経緯 → `docs/migration.md`
  **カードIDを指定した質問（§5.0）では README も読まない。** §5.0 の手順だけで足りる。
- 機能別の決まりは `docs/rules/` に分けてある（§5 の「機能別の決まり」の表）。**表に当たる作業を始める前に、その行のファイルを必ず読む。**
- 変更前に対象ファイル、起動方法、実行中サービス、永続データの場所を確認する。
- 親ディレクトリの `../../AGENTS.md` も適用される。矛盾する場合は、このファイルのプロジェクト固有ルールを優先する。
- このディレクトリはGitリポジトリ `yamashita-yukihito/gyousei-lab` として管理する。**GitHub上はpublicである**（2026-10-31に、privateのつもりの記述と実態が食い違っていたのが分かり、利用者がpublicのままpushすると判断した）。pushした内容はログインなしで誰でも読めるので、秘密情報を含めない。親の `yuki-services` はGitリポジトリではないため、親で `git init` しない。
- **残作業（利用者が「あとでやる」と決めた作業）の正本は `static/exam-analysis-2026/analysis.json` の `backlog` と、各問の `actions` の `status: "memo"`**（画面は本試験の分析ページの「作業メモ」欄）。利用者は忘れるので、後回しにした作業は必ずここへ足し、済んだら `done` にする（2026-11-09に利用者が依頼）。
- **いま進んでいる作業（2026-11-17時点）は、令和8年度の本試験の1問ずつ分析**（決まりは `docs/rules/exam-analysis.md`）。番号順で、どこまで済んだかは `static/exam-analysis-2026/analysis.json` の `questions` で確かめる。利用者が問題の写真を1問ずつ渡すので、その問だけ進める。
- **「余ったトークンで自律作業（最適化）をして」と頼まれたら `docs/ai-idle-work/README.md` を読む**（2026-12-10に利用者が依頼。作業の一覧は同じフォルダの `TASKS.md`、引き継ぎは `LOG.md`）。
  **「自律作業を止めて」「再開して」と頼まれたら、`docs/ai-idle-work/jiritsu-skill/SKILL.md` のとおりにする**（利用者が打つ `/jiritsu stop`・`/jiritsu start` と同じ。2026-12-25に利用者が依頼）。
- **だれが（どのモデルが）やったかを残す**（2026-12-25に利用者が依頼）。コミットの末尾に `Co-Authored-By: <モデル名と版>` と `AI-Via: <Claude Code／agy など>` の2行を付け、カードを足したら作成者を記録する。
  気づいた得意・ミスは `docs/ai-idle-work/AI_TEAM_NOTES.md` の 4.2 へ1行で足す。書き方は `docs/rules/ai-authors.md`。
- `rg` は `/opt/homebrew/bin/rg` にある（2026-11-17に確認。以前は未導入だった）。見つからない環境では `grep` と `find` を使う。

## 2. このサービスの目的

- 1人の利用者がLAN内で使う行政書士試験の学習サービス。
- 実際に問題を解きながら教材・弱点分析・分野横断学習を育てる長期プロジェクト。
  **令和8年度（2026-11-08）は受験済み。** 次の目標は令和9年度（2027-11-14見込み。計画の正本は `static/plan-2027.html`）。
  この文書と `docs/rules/` の「今年」「残り時間が短い」は、断りがなければ令和8年度の時点の判断を指す。来年向けに見直すものは残作業（§1）に書いてある。
- 過去問、○×学習カード、記述式、解説、類似肢、回答履歴を扱う。
- **主役は○×学習カードである。** このラボは、カードを繰り返し解いて論点を体に入れるための道具として作る。
  収録済みの過去問569問は**おまけ**であり、本番での聞かれ方を確かめたり、カードの根拠（⑤）を示したりする
  ための参照用に置いてある。569問を周回することは主な使い方ではない。
  - したがって、**新しい学習機能はまずカード側で作る。** 「今日の学習」のような暗記のための日課も、
    カードの回答履歴から組み立てる。過去問側に同じものを二重に作らない。
  - **初見問題の取り置き（holdout）は作らない。** 569問を暗記してしまうほど周回しないうえ、
    直近4年度は利用者が実際に受験しており、そもそも初見ではない（2026-08-02に判断）。
  - カードと過去問で優先順位を迷ったら、カード側を先に直す。
- 会員登録、利用者分離、IP別集計、Basic認証は、ユーザーが改めて求めない限り追加しない。
- 行政法、憲法、民法、商法・会社法、基礎法学、基礎知識の全6科目を同じアプリ・同じデッキで扱う。
- 科目別、全分野頻出、苦手、分野横断は別アプリへ複製せず、共通学習エンジンのfilter preset / `studyView` として作る。
- 構成・データフロー・正本・ロードマップの正本は `ARCHITECTURE.md`。人間向けは `static/architecture.html`。
- **勉強時間・得点・カードの増減の話をする前に `docs/rules/score-plan.md`（§5.4 得点設計）を読む。**時間が足りないからカードを減らす提案、安定して合格するために記述を仕上げる提案、1点の予測（「想定176点」など）は、そこで利用者が「しない」と決めている。

## 3. 配置と実行環境

- ソース: `~/dev/yuki-services/apps/gyousei-lab/`
- 静的UI: `static/`
- 学習カードの正本: `content/explanation_cards.json`（Git管理。2026-07-30に非公開領域から移した）
- 民法・固定配役ドリルA〜D案: `static/minpo-a/`〜`static/minpo-d/`（現在の学習用はD案、正本は `static/minpo-d/chapters.json`）
- API: `server.py`
- テスト: `tests/`
- 問題生成コード: `authoring/`
- 問題バンドルとSQLite: `~/.local/share/yuki-services/gyousei-lab/`
- 非公開編集データ:
  `~/.local/share/yuki-services/gyousei-lab/authoring/`
- ログ: `~/Library/Logs/yuki-services/gyousei-lab/`
- LAN URL: `http://192.168.10.102:8080/services/gyousei-lab/`
- API直接待受: `127.0.0.1:8817`
- launchd label: `com.yuki.gyousei-lab`
- nginxは `static/` を直接配信し、`/services/gyousei-lab/api/` と `/health` だけをAPIへ転送する。

ソース、実行時データ、ログを混在させない。問題バンドル、SQLite、WAL、ログ、キャッシュをソース側へコピーしない。
例外は**学習カードの正本 `content/explanation_cards.json` だけ**である。これは手で頻繁に書き換える著作物で、変更履歴と差分レビューがそのまま価値になるため、2026-07-30にGit管理へ移した。取得スナップショット、⑤の出典、頻出度監査、SQLiteは従来どおり非公開編集データ配下が正本で、ソース側へ持ち込まない。`content/` はnginxの配信対象外（配信されるのは `static/` だけ）なので、Webへは出ない。

## 4. 絶対に守る互換性

- `production.sqlite3` は利用者の正本データ。削除、初期化、別DBでの上書きをしない。
- 回答イベントは追記型として扱い、既存回答を更新・削除する仕様へ変えない。
- 卒業・絶対覚えた・自信度も追記型の `card_marks` に置く。リセットは「ここより前を習得判定に数えない」区切りであって、回答や過去の卒業回数を消す操作ではない。「絶対覚えた」を全リセットの対象にしない。
- **「絶対覚えた」は通常の「おまかせ」と「苦手・要観察」から外すための手動印であり、永久非表示の印ではない。** 「全問題を出す」と「卒業済みだけ」には、習得済みと同様に必ず含める。名称だけから「どの出題範囲にも出さない」と解釈して変更しない。
- カードID、問題ID、既存のdeck ID `administrative-law-frequent-10` を不用意に変更しない。ID変更は回答履歴との対応を切る。
- 今後の科目も既存の1デッキへ追加し、`subjectId` で絞り込む。科目ごとに別deckへ分割しない。
- 行政法用、民法用、全分野頻出、苦手などの画面でも、同じカードIDと回答履歴を共有する。
- APIの公開用projectionを迂回して、内部パス、provider解説全文、prompt、ログをブラウザへ返さない。
  - **`sourceRefs[].rawId` は公開カードへ残さない**（2026-08-05に削除）。bundle生成の照合にだけ使う。
    **bundle生成側と `server.public_projection()` の両方で落とす。** 生成側だけだと、
    作り直す前の古いbundleが載っているときに素通りする。
    画面には年度・問番号・肢番号・公開URL・relationがあれば足りる。
  - **⑤の `choiceId` / `questionId` は例外とし、取得元のIDを含んだまま出す**
    （2026-08-05に利用者が判断してルールを緩めた）。これはカードと⑤を突き合わせる
    **結合キー**で、振り直すにはbundleと画面の両方を同時に変える必要があり、
    間違えると⑤がまるごと出なくなる。得られるものに対して危険が大きい。
    そもそも直近10年については `providerUrl` を意図して出しているので、
    IDだけ隠しても筋が通らない。privateリポジトリ＋LAN内でしか開かないという前提も踏まえた判断（リポジトリは実際にはpublicだった。§1参照）。
    **この判断を蒸し返して振り直しを始めない。**
- **回答履歴はカードIDだけで引き継ぐ。** A・B・C・正解・法令基準日のどれを直しても、同じカードIDなら過去の回答・卒業回数・「絶対覚えた」・自信度をそのまま数える（2026-07-30に変更）。編集のたびに履歴が消えることを心配しなくてよい。
- `answerRevision`（A・C・正解・法令基準日のハッシュ）は「どの版に対する回答か」の記録として残すが、集計では見ない。**論点そのものが別物になるなら、同じIDを使い回さず新しいカードIDにする。** 同じIDのままなら、その論点の履歴として数え続ける。
- **カードを足したら、同じ作業のうちに頻出度監査正本 `curation/card_frequency_2006_2025.json` へも入れる。** 画面に頻出度を出す以上、その数がどの問題から来たのかは正本に残っていなければならない。カードの`frequency`だけを先に書いて監査を後回しにしない（2026-07-31にこれをやって13枚が半年分ずれた）。`tests/test_card_frequency_audit.py` がID集合の一致とラベルの整合を見ている。ラベルは問題数で機械的に決まる（1〜2=重要論点、3〜5=繰り返し出題、6〜9=頻出、10以上=最頻出）ので、手で書き換えない。

### 4.1 利用者が「今のままでよい」と決めたもの

外部AIのレビューで挙がったが、2026-08-02に利用者が現状維持と判断した。**蒸し返さない。**

- **オフラインで保留した回答と、その後のカード改訂の競合。** 保留中に正解が変われば再送時は新しい正解で判定されるが、カードの改訂は文章の読みやすさを直す程度で正解そのものは変えない運用なので、問題にならない。回答時の`isCorrect`を保留データへ固定する仕組みは作らない。
- **カード編集の楽観ロック。** 複数タブで同じカードを開く使い方をしないので、後から保存した側が上書きしてよい。source digestを照合して409を返す仕組みは作らない。
- **弱点分析（苦手・要観察）は「リセット」を見ない。** リセットより前の誤答も数えるので、リセットを押しても苦手に残ることがある。2026-11-12の調査で挙がり、利用者が「そのままでいい」と判断した。`weakness_analysis.py` に `card_marks` のリセットを読ませる変更をしない。

## 5. UI・文章の確定方針

ここにはカードの文章の決まり（A・B・C・改行・主語と相手）だけを置く。図（⑧）・⑤〜⑦・深掘り・「答えを見る」などの画面の動き・ひとこと・編集と保存の口の決まりは `docs/rules/cards.md`（下の表の「§5（続き）」）。

- **Aは過去問の肢の原文をそのまま使う。** 装飾記法を足すのはよいが、**記法を外した文字列が⑤の肢と1文字も違わない**こと。条文や判例を自分の言葉で一般命題へ言い換えたAを新しく作らない。本番で問われるのは肢の書きぶりそのものなので、そこごと覚える。
  - 例外は、**⑤にその論点を正面から問う肢が無いとき**（条文の要件を一つずつ確かめる型の論点、記述式から作った論点など）。そのときだけ自作の命題でよい。無理に別の肢へ寄せて、カードの論点そのものを変えない。
  - **そのまま使えない場合**は、次のどれかである。(1) 肢が `A・B・C` や `甲・乙・丙` で当事者を指しており、設問側の事案設定が無いと読めない。(2) 肢が列挙の断片で、文になっていない。(3) 原文に注番号（`*4` など）が入っている。(4) カードが複数の肢や条文をまとめており、どの肢とも1対1にならない。この4つに当たるときだけ自作の命題でよい。
  - **候補を選ぶときは、旧Aといちばん重なる肢を選ぶ。** 短い肢を選ぶと、旧Aが持っていた限定（「その根拠となる規定が法律に置かれているものに限る」など）や、subtopic が指す論点の一部が落ちる。
  - **`tests/test_variant_a_matches_source.py` がこれを機械で見ている。** 完全一致でも自作でもなく、**1〜数文字だけ違う**Aは書き写しのミスなので落とす（装飾を足すときに読点を1つ増やす、うっかり言い換える、など）。注番号を外しただけのものは例外(3)なので通す。一致率が70%を下回っても落ちる。
- **B・CはAと同じ結論の文にする。** A・B1・B2・Cは4つとも回答ボタンより上に表示されるため、B・CがAの逆や正解そのものを書くと○×が割れる。Aが誤りの命題なら、B・Cも同じ誤りの命題を平易にしただけの文にする。断定型で書き、「この命題は〜と言っています」という引用の型は使わない。正解は回答後に出る `correction`・`explanations`・`memoryPoint` へ書く。
- Bは必ず2案を持つ。
  - 1案目: 日常の場面から説明する、やさしい言い換え。
  - 2案目: 問題に応じて「用語からほどく」「条件を並べる」「時間の流れで追う」などを選ぶ。
- Bは、頭が回っていない時でも一度で場面を想像できる文章にする。専門用語を専門用語のまま説明しない。最短要約はCの役割。
- 改行は意味の切れ目だけに使う。1行ごとの過剰な改行や、長い一段落を避ける。
- **主語と相手をなるべく省略しない**（2026-10-29に利用者が指示）。多少冗長になってもよいので、「誰が」「誰に対して」を書く。
  利用者は勉強中で、誰が誰に請求・追及・主張できるのかが省かれると混乱する。カード・⑨質問ノート・演習D案・チャットの説明のすべてに当てはめる。
  例：×「相手方に過失があっても、無権代理人が自分の無権限を知っていれば責任を追及できる」
  　　○「相手方に過失があっても、無権代理人が自分の無権限を知っていれば、相手方は無権代理人に対して責任を追及できる」
  ただしAは過去問の肢の原文どおりに書く決まりなので、Aの主語は足さない（B・C・解説で補う）。

### 5.0 ⑨ 質問ノート（`learnerQa`、2026-10-24に追加）

利用者は今後、**カードIDを指定して分からないことを質問する**。そのときは回答をチャットで返すだけで終わらせず、
**同じ作業のうちにそのカードの `learnerQa` へ質問と回答を追記する**（利用者の指示。今年不合格でも、
来年このカードで深く勉強し直せるようにするため）。

- 形：`{"id": "qa-YYYYMMDD-n", "askedAt": "YYYY-MM-DD", "question": "…", "answer": "…", "pastExams": [...], "figures": [...]}` の配列。
  `pastExams`（`{"label": "令和6年問32", "url": 合格道場の問題ページ}`）は回答の下に「過去問を開く」として出す（2026-10-29に追加）。
  **手で書かない。** 本文に「令和6年問32」の形で書けば、スクリプトが全分野カタログからURLを引いて付ける。
  **追記だけにし、前の質問を書き換えたり消したりしない**（誤りが見つかったときの訂正だけは行い、完了報告に書く）。
- `question` は利用者の言葉をなるべくそのまま、素の文字列で書く（装飾記法は使えない）。取得元の解説を引くときは要旨に留める。
- `answer` は①②と同じ装飾記法で書き、`check_markup` を通す。最初に結論を書き、条文・判例番号を付ける。
  利用者が持った誤解の原因（用語の取り違え、取得元解説の言葉足らず、B・Cがわざと誤りの命題であることなど）にも触れる。
- **覚えやすさを優先して書く**（2026-10-24に利用者が指示）。教科書的な理由に加え、**現場の場面を思い浮かべられる説明**
  （誰が何をして、どこに手間がかかるのか）と、短い覚え方の一言を入れる。実務で使うためではなく、エピソードとして覚えるため。
  たとえ話の場面は架空でよいが、条文上の結論は崩さない。**判例の細部（裁判官の内訳・下級審の量刑など）は裏取りしなくてよい**（目標は6割）。
- 図は `figures` に2枚まで。置き場所・alt・captionの決まりは⑧と同じ（`static/assets/card-figures/`）。
  SVGで描いてよく、描いたら実際に画像化して文字の重なりを確かめる。**図の中身も条文・判例で裏を取る。**
- 画面では回答後に「⑨ 質問ノート」として最後に出す（回答前に出すと○×が割れる）。高速○×では「深掘り…も見る」を押すまで隠す。
  検索（画面とサーバーの両方）の対象にも入っている。
- 編集フォームのJSON欄からも直せる（`EDITABLE_FIELDS` に入れた）。Anki書き出しには出さない。
- 追記したら `card_edit.validate_card` を全カードへ通し、テスト→bundle作り直し→差し替えまでを同じ作業で行う
  （bundle生成は `learnerQa` を投影する。古いAPIプロセスは古い生成コードを抱えているので、生成コードを変えたらAPIを再起動する）。

**手順（トークン節約のためこの順で。§1の README・HANDOFF などは読まない）**

1. カードはIDで1枚だけ引く（正本全体を開かない）。書き方は §5.0 とメモ「質問ノートの書き方」に従う。
2. 過去問の出典は、カードの⑤と `static/*-d/chapters.json` の `examRefs`、リンクは同じファイルの `examLinks`。
3. **全文（結論 → 表・箇条書き → 場面 → 誤解の原因 → 過去問 → 覚え方の一言）は⑨にだけ書く。チャットは結論と要点2〜4行だけ
   にする（過去問リンクも不要。リンクは⑨に付く）**（2026-10-29に利用者が指示。同じ解説を2回出力するとトークンが倍になる）。
4. 図は `static/assets/card-figures/<カードID>-qa<n>-<名前>.svg` に置く。同じ内容を `{"question", "answer", "figures"}` のJSONにし、
   `/opt/homebrew/bin/python3.12 scripts/add_learner_qa.py <カードID> <QA.json> --render <scratchpad>` で検証とPNG化だけ行い、PNGで文字の重なりを見る。
   既存の⑨の本文を直したら `--relink` で過去問リンクを付け直す。
5. `--render` を外して同じコマンドを流す。追記→全カード検証→tests→bundle作り直し・差し替え→APIでの確認まで行い、失敗したら正本を戻す。API再起動は要らない。
6. 自分の追記と図だけをコミットする。ほかの未コミット差分が同じ正本にあるときは、HEADの正本に自分の `learnerQa` だけを足した版を
   `git hash-object -w` → `git update-index --cacheinfo` で積む。

### 機能別の決まり（`docs/rules/`。触る前に読む）

2026-11-12に、特定の機能だけに関わる節（§5.1〜5.2.3、§5.5〜5.16、§7.1）を `docs/rules/` へ分けた（利用者の依頼。毎回の読み込みを減らすため）。2026-12-17に、§5 の図・⑤〜⑦・画面の動き・保存の口、§5.3、§5.4、§7 の追加手順、§8、§9 も分けた（同じく利用者の依頼）。
決まりの中身と節番号は変えていないので、ほかの場所の「§5.9」のような参照は、下の表のファイルを指す。

- **下の表の「触るもの」に当たる作業を始める前に、その行のファイルを必ず読む。読まずに触らない。** 複数に当たるなら全部読む。
- 分けたファイルも AGENTS.md と同じ効力を持つ正本である。「蒸し返さない」と書かれた判断もそのまま有効。
- 新しい機能の決まりは `docs/rules/` にファイルを足し、この表に1行足す。AGENTS.md の本体には、毎回の作業に関わる決まりだけを書く。

| 節 | ファイル | 触るもの |
|---|---|---|
| §5（続き） | `docs/rules/cards.md` | カードの図（⑧）・⑤実際の肢・⑥・⑦・深掘り・ひとことを足す・直す、学習画面（`static/app.js` のカード表示・回答ボタンまわり・「答えを見る」「解く前に答え」）を触る、編集／書き出し／取り込み・`POST /api/card-source`・`card_edit.py`、スクリプトでカードを足す・直す（bundle前の検証） |
| §5.1 | `docs/rules/memorize-quiz.md` | 処分性・原告適格・訴えの利益のカード、暗記クイズ（`static/tools/`、`scripts/tools_quiz/`）、ひとこと（`news`） |
| §5.2〜5.2.3 | `docs/rules/drill-d.md` | 演習D案（`static/minpo-a/`〜`minpo-d/`、`static/*-d/`、`scripts/drill_d/`）、「飛ばしてよい」（`skipNote`）、勘で解くコツ（`guide`）、捨てる3分野（`scripts/simple_rules/skip_fields.py`） |
| §5.3 | `docs/rules/card-selection.md` | カードにするかを決める、論点の出題回数を数える（記述式・令和8年度の数え方、出題0〜1回でも作る例外、一般知識を作らない決まり、旧10年の⑤） |
| §5.4 | `docs/rules/score-plan.md` | 得点設計（`static/score-plan.html`）・勉強時間・カードの増減の話、商法・会社法のカードの扱い |
| §5.5 | `docs/rules/mock-exam.md` | 本試験形式の通し演習（`static/mock-exam/`、`mock_exam_results`、学習画面の `?cardIds=`） |
| §5.6 | `docs/rules/memorize-map.md` | 暗記と思考の仕分け（`static/memorize-map/`） |
| §5.7 | `docs/rules/card-video.md` | カード動画（`static/card-video/`、`scripts/card_video/`、VOICEVOX） |
| §5.8 | `docs/rules/subject-maps.md` | 科目別マップ（`static/*-map/`）、優先度の印「重点／抑えめ／捨て候補」 |
| §5.9 | `docs/rules/sense-and-technique.md` | 法律家の常識（`static/simple-rules/`）、絞り込みテクニック（`static/technique/`）、法理・法原則（`static/legal-doctrines/`）、カードの「使える常識・テクニック」（`static/assets/card-hints.json`）、学習画面の絞り込み「集中が切れた時」「最近解いたカード」 |
| §5.10 | `docs/rules/text-marks.md` | カード以外のページの文字の色（`static/assets/text-marks.js`） |
| §5.11 | `docs/rules/numbers.md` | 数字の覚え方（`static/numbers/`）、`card-hints.json` の `numbers` |
| §5.12 | `docs/rules/exam-practice.md` | 本試験形式の練習（`static/exam-practice/`）、過去問原文タブの `?questionIds=` |
| §5.13 | `docs/rules/plain-words.md` | 読みのたすけ（`static/assets/plain-words.js`・`plain-words.json`） |
| §5.14 | `docs/rules/written-patterns.md` | 記述の型を読む（`static/written-patterns/`） |
| §5.15 | `docs/rules/case-phrases.md` | 判例の言い回し（`static/case-phrases/`） |
| §5.16 | `docs/rules/exam-analysis.md` | 本試験の分析（`static/exam-analysis-2026/`、`scripts/question_slots/`）。**1問ずつの分析を頼まれたら必ず読む** |
| §7（追加の手順） | `docs/rules/ops.md` | 全分野データ件数の再生成、launchd plist・nginx設定を触る、画面の撮影 |
| §7.1 | `docs/rules/study-queue.md` | 「今日の学習」（`study_queue.py`、FSRS、回答後の4評価、`learningType`）、Anki書き出し |
| §8 | `docs/rules/sqlite.md` | SQLiteのschema・テーブルの作り直し・移行、バックアップ（`scripts/backup-private-data.sh`） |
| §1（続き） | `docs/rules/ai-authors.md` | コミットの印、カードの作成者の記録（`content/card_authors.json`）、モデルごとの特徴のメモ（`AI_TEAM_NOTES.md`） |
| §9 | `docs/rules/ai-handoff.md` | 別環境のAIへの依頼・レビュー・受け渡し（`*_REQUEST.md`／`*_RESPONSE.md`、`static/docs/`） |

### カードを足す・直すときの確認表

カードを足したら、同じ作業で次も直す（「テスト」＝漏れをテストが落とす。「手」＝テストでは分からないので自分で確かめる）。詳しい決まりは各節にある（§5 は AGENTS.md と `docs/rules/cards.md`、ほかは上の表のファイル）。

- 頻出度監査 `curation/card_frequency_2006_2025.json`（§4。テスト）
- 作成者（モデル名と版・経路）`content/card_authors.json`（`scripts/ai_authors.py add`。`docs/rules/ai-authors.md`。テスト）
- ひとこと `static/assets/card-hitokoto.json`（§5。テスト）
- その科目のマップ `static/<科目>-map/content.md`（§5.8。テスト）。頻出以上なら `static/memorize-map/content.md` にも（§5.6。テスト）
- カード動画の回 `scripts/card_video/episodes.json`（§5.7。テスト。回へ足すだけで、動画の書き出しは頼まれたときだけ）
- ×のカードなら `static/assets/card-hints.json` の `break`（§5.9。テスト）。数字が判定に効くなら `numbers`（§5.11。手）
- 判例のカードなら `static/assets/card-a-role.json`（§5。手）。憲法の判例の肢を⑤へ足したら `role`（§5。手）
- ⑤の×の肢の誤っている箇所 `static/assets/related-spots.json`（§5。手）
- 処分性・原告適格・訴えの利益のカードなら `static/app.js` の `MEMORIZE_ONLY_CARD_IDS`（§5.1。手）
- 旧10年・令和8年度の肢を⑤へ足したら、出典の記録とURL（§5.3）。令和8年度の肢なら、監査正本のそのカードの `exam2026.questionKeys` にも `2026-q<問>` を足す（§5.3。テストはラベルと回数の一致だけを見る）
- 本試験形式の練習に出ている問の肢を⑤へ足した・直したら、`static/exam-practice/sets.json` を組み立て直す（§5.12。手。`scripts/check_card_sync.py` が、結びが古い問を警告で知らせる）
- 財政のカードで記事や資料に触れたら、③根拠資料にURL（§5.3。手）
- 新しい専門用語を使ったら、読みのたすけの辞書 `static/assets/plain-words.json`（§5.13・§5.14。手）
- 最後に、全カードへ `card_edit.validate_card` → `tests/` → bundleの作り直しと差し替え（§5、§6）

## 6. 問題・バンドルを変更する時

- 問題生成コードは`authoring/`、取得スナップショット・抽出結果・⑤の出典・監査データは非公開編集データ配下を正本とする。学習カードの正本だけは `content/explanation_cards.json`（Git管理）である。`gyousei-production-bundle` の `--explanation-cards` の既定はこのパスで、環境変数 `GYOUSEI_CARD_SOURCE` で上書きできる。既定を非公開領域へ戻さない。
- 合格道場の平成18〜令和7年度・全分野1,139問は、非公開編集データの`all_subjects/`にある。直近10年569問は解説558問を含み、旧10年570問は問題と当時の答えだけで解説はない。`all_subjects/README.md`と各期間の`reports/validation.json`を先に確認する。
- `all_subjects/`は次科目の編集資料であり、現行の行政法bundleへ自動投入しない。科目別に正本ルールへ昇格させ、B二案・C・深掘り・常識力は独自に作る。
- 全分野候補を作る時、没問・正解なし・組合せ・個数・多肢・記述を正解番号だけで自動○×化しない。`gyousei-dataset-inventory` のsafe候補数と除外理由を確認する。
- 令和2〜7年度の公式全科目コーパスは`authoring/reference/official-r2-r7/`に隔離されている。論点候補の探索だけに使い、出題当時の正誤を2026年基準の正誤として公開しない。
- リリース済みbundleを手作業で直接つぎはぎしない。候補データ、監査データ、公開bundleを分ける。
- bundleの収録を減らす変更は、`gyousei-production-bundle` が自分で止める。`--compare-to`（既定は稼働中の `gyousei-production.json`）と比べて過去問・カード・⑤の肢・過去問の科目別件数・形式別件数・**カードの科目別件数**のどれかが減っていれば、`--allow-shrink` を付けない限り失敗する。カードを意図的に取り下げる時だけ `--allow-shrink` を付け、何を減らしたかを完了報告に書く。
- 件数のfail closed検証（`--expected-card-count` など）は「指定した数と一致するか」しか見ないため、科目がまるごと落ちる縮小は検出できない。上の収録減チェックと `--question-manifest`（既定 `config/all_subjects_current_target.json`）の2つが、その担保になっている。既定値を行政法だけのパスへ戻さない。カードは全科目が1デッキに同居しているため、総数だけを見ると**ある科目が丸ごと落ちても別の科目の増加で相殺されて気づけない**。`summary.explanationCardSubjectCounts` による科目別の比較を外さない。
- 新しい科目・問題・カードには安定した `subjectId` を付ける。画面の件数を行政法の現件数で固定しない。
- 既存bundleを置換する時は、schema、全参照、件数、内部情報漏洩を検証し、権限 `0600` でatomicに置き換える。
- 合格道場の正答・解説を編集上の第一基準にするが、解説本文をそのまま転載しない。B、C、深掘り、常識力は独自文にする。
- 令和8年度試験向けの法令基準日は `2026-04-01`。取得日や今日の日付と混同しない。

## 7. 編集と検証

- 既存の書き方と構造を確認してから、必要最小限の変更を行う。
- 無関係なリファクタリングや、利用者の既存変更の巻戻しをしない。
- `static/` はnginxが直接配信しているため、UIファイルの変更は保存直後から本番へ反映される。試作コードを置かない。
- JavaScriptやCSSを変更したら、`APP_VERSION` と `index.html` のクエリ版を同時に更新し、古いキャッシュを避ける。
- 全体構成、主要画面、データ正本、分析方式、ロードマップを変更したら、`ARCHITECTURE.md` と `static/architecture.html` を同じ作業で更新する。件数はHTMLへ手入力せず、集計APIから表示する。
- UIのAPI基準は相対URL `api` であり、末尾スラッシュ付きの `/services/gyousei-lab/` とnginxの転送規則が前提。理由なく `/api` の絶対URLへ変えない。
- UI変更ではPC幅とスマホ幅を実ブラウザで確認する。
- 回答POSTを含むブラウザテストは、本番SQLiteへ向けない。別ポート・一時DBで行う。
- `server.py` 変更後は、テスト成功後にlaunchdを再起動する。静的ファイルだけの変更ではAPI再起動は不要。
- nginx設定を変更していないのにnginxを再起動しない。設定変更時は先に `nginx -t` を通す。
- nginxの設定は `~/dev/yuki-services/deploy/macos/nginx/yuki-services.locations.conf` を正本にし、実設定だけを直接編集しない。

基本確認:

```bash
cd ~/dev/yuki-services/apps/gyousei-lab
PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/python3.12 -m unittest discover -s tests -v
/opt/homebrew/bin/node --check static/app.js
curl -fsS http://127.0.0.1:8817/health
curl -fsS http://192.168.10.102:8080/services/gyousei-lab/health
```

問題生成コードの確認:

```bash
cd ~/dev/yuki-services/apps/gyousei-lab/authoring
export GYOUSEI_DATA_ROOT="$HOME/.local/share/yuki-services/gyousei-lab/authoring"
PYTHONDONTWRITEBYTECODE=1 /opt/homebrew/bin/uv run \
  python -m unittest discover -s tests -v
```

全分野データ件数の再生成・launchd plistの同期・nginx設定と画面撮影の確認は `docs/rules/ops.md`。

API再起動:

```bash
launchctl kickstart -k "gui/$(id -u)/com.yuki.gyousei-lab"
curl -fsS http://127.0.0.1:8817/health
```

### 7.1 「今日の学習」キューとAnki書き出し

`docs/rules/study-queue.md` へ分けた（§5 の「機能別の決まり」の表）。`study_queue.py`・回答後の4評価・`learningType`・Anki書き出しを触る前に読む。

## 8. SQLiteを扱う時

- 稼働中DBを単純な `cp` でバックアップしない（SQLite backup API か `.backup`）。`production.sqlite3-wal` と `-shm` を独立した正本として扱わない。
- schemaの変更・テーブルの作り直し・バックアップ（`scripts/backup-private-data.sh`）を触る前に `docs/rules/sqlite.md`（§8 の本文）を読む。

## 9. AI間の連絡

別環境のAIへ設計確認・レビュー・作業指示を渡すとき、その回答を受け取るときは `docs/rules/ai-handoff.md`（§9 の本文）を読む。連絡文に秘密情報を入れない。

## 10. 完了報告

- 何を変更したか。
- どの検証を実行し、結果がどうだったか。
- APIやnginxを再起動したか。
- 本番データと回答履歴を変更したか。
- 未解決事項や、次の担当者が判断すべき点。

を日本語で簡潔に報告する。
