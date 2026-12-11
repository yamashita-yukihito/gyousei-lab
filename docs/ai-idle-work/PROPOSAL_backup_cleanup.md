# 提案 B2：実行時データの退避ファイル（`pre-*`）の整理案

- 作成日: 2026-12-10
- 状態: **2026-12-11 案Bを実行済み**（先に `scripts/backup-private-data.sh` で 121 MB の Mac 外バックアップを取得し、不要な `pre-*` 計181本・351.83 MB を `trash` でゴミ箱へ移動。直近世代11本・正本・SQLite 系はすべて保持）
- 対象: backlog『調査で見つかった小さな残り』の(7)（`~/.local/share/yuki-services/gyousei-lab/` 配下の退避ファイル）
- 方針: **この提案の作成時点では1本も消していない。** どの案にするか利用者が選んだあと、次回の作業で `trash` を使って整理する。

## 1. 現状のまとめ（2026-12-10 時点）

稼働中の正本とは別に、差し替え前の保険として残った `pre-*` ファイルが **計205本・415.9 MB** ある。

| 場所（`~/.local/share/yuki-services/gyousei-lab/` 配下） | 本数 | 合計容量 | 期間 | 性質・バックアップとの関係 |
|---|---:|---:|---|---|
| ルート直下 `gyousei-production.pre-*.json` | 53 | 311.6 MB | 2026-07-27〜11-09 | **bundleの旧世代**（正本から再生成可能）。Mac外バックアップ対象外 |
| ルート直下 `production.pre-mockresults-*.sqlite3*` | 3 | 0.6 MB | 2026-10-21 | SQLite移行前退避（**正本系なので残すのが安全**） |
| `backups/` | 10 | 21.4 MB | 2026-07-26〜10-26 | SQLite退避＋旧bundle退避（バックアップ対象外） |
| `authoring/canonical/*.pre-*` | 85 | 59.6 MB | 2026-07-19〜12-10 | ⑤出典・旧カード正本の退避。**`backup-private-data.sh` が丸ごと控えに入れる** |
| `authoring/curation/*.pre-*` | 40 | 10.1 MB | 2026-07-27〜11-15 | 頻出度監査の旧退避。**`backup-private-data.sh` が丸ごと控えに入れる** |
| `authoring/question_slots/work_q9/*.pre-*` | 2 | 11.0 MB | 2026-11-15 | 問9作業時の一時退避（bundle 7.8MB＋カード3.2MB）。**バックアップ対象内** |
| `authoring/backups/` | 1 | 1.2 MB | 2026-07-30 | 外部AI交換前の旧カード退避（バックアップ対象外） |
| `authoring/review/decisions/*.pre-*` | 1 | 0.01 MB | 2026-07-29 | 頻出度レビューの旧版（バックアップ対象外） |
| `exam-2026/analysis/transcripts.pre-q*.json` | 10 | 0.4 MB | 2026-11-09〜11-19 | 書き起こし追記前の退避。symlink越しにLANから見える点だけ注意 |

## 2. ルート直下 `gyousei-production.pre-*.json` 全53本の一覧

すべて差し替え前の公開bundleの控え。学習カードの正本は Git（`content/explanation_cards.json`）に履歴があり、⑤の出典は `authoring/canonical/related_question_source.json` にあるため、必要なら当時のコミットから再生成できる。

| # | 更新日時 | 容量 | ファイル名 | 作った作業（ファイル名から推定） |
|---:|---|---:|---|---|
| 1 | 2026-07-27 02:58 | 3.88 MB | `gyousei-production.pre-civil-20260727.json` | 民法カード投入前 |
| 2 | 2026-07-27 02:58 | 4.06 MB | `gyousei-production.pre-evidence-round2.json` | 根拠・⑤拡充2周目前 |
| 3 | 2026-07-27 10:56 | 4.09 MB | `gyousei-production.pre-markup80.json` | 装飾記法80枚反映前 |
| 4 | 2026-07-27 20:48 | 4.11 MB | `gyousei-production.pre-general-knowledge.json` | 基礎知識カード投入前 |
| 5 | 2026-07-28 01:59 | 4.24 MB | `gyousei-production.pre-bc-rewrite-20260728.json` | B・C書き直し前 |
| 6 | 2026-07-28 12:25 | 4.29 MB | `gyousei-production.pre-newcards-20260728.json` | 新規カード追加前 |
| 7 | 2026-07-28 12:30 | 4.32 MB | `gyousei-production.pre-sourcelink-20260729.json` | 出典リンク追加前 |
| 8 | 2026-07-29 02:05 | 4.33 MB | `gyousei-production.pre-shoho-20260729.json` | 商法・会社法カード追加前 |
| 9 | 2026-07-29 03:25 | 4.50 MB | `gyousei-production.pre-kenpo-20260729.json` | 憲法カード追加前 |
| 10 | 2026-07-29 10:03 | 4.74 MB | `gyousei-production.pre-kiso-20260729.json` | 基礎法学カード追加前 |
| 11 | 2026-07-29 11:08 | 4.92 MB | `gyousei-production.pre-table-20260729.json` | ⑦比較表追加前 |
| 12 | 2026-07-29 11:20 | 4.94 MB | `gyousei-production.pre-cross-20260729.json` | ⑥他分野比較追加前 |
| 13 | 2026-07-29 12:36 | 4.96 MB | `gyousei-production.pre-gen-20260729.json` | 一般知識系整理前 |
| 14 | 2026-07-29 14:12 | 5.05 MB | `gyousei-production.pre-review-20260729.json` | レビュー反映前 |
| 15 | 2026-07-31 21:06 | 5.39 MB | `gyousei-production.pre-freq13-20260802-163446.json` | 頻出度監査13枚補正前 |
| 16 | 2026-08-02 16:34 | 5.39 MB | `gyousei-production.pre-4cards-20260803-113129.json` | カード4枚追加前 |
| 17 | 2026-08-03 11:31 | 5.42 MB | `gyousei-production.pre-fp6-20260803-115649.json` | 頻出候補6枚追加前 |
| 18 | 2026-08-03 15:08 | 5.46 MB | `gyousei-production.pre-archive-20260803-162114.json` | 旧10年の⑤導入前 |
| 19 | 2026-08-03 16:58 | 5.49 MB | `gyousei-production.pre-sweep-20260803-165908.json` | 頻出度総点検反映前 |
| 20 | 2026-08-05 12:17 | 5.77 MB | `gyousei-production.pre-learningtype-20260807-235501.json` | `learningType` 付与前 |
| 21 | 2026-08-07 23:55 | 5.77 MB | `gyousei-production.pre-quotefix-20261020-211041.json` | 引用・表現修正前 |
| 22 | 2026-10-20 21:10 | 5.77 MB | `gyousei-production.pre-reviewfix-20261021-101411.json` | レビュー指摘修正前 |
| 23 | 2026-10-21 10:14 | 5.77 MB | `gyousei-production.pre-gyoseihou-20261021-102505.json` | 行政書士法改正カード5枚追加前 |
| 24 | 2026-10-21 10:25 | 5.80 MB | `gyousei-production.pre-cardgap-20261022.json` | カード不足補充1回目 |
| 25 | 2026-10-22 17:51 | 6.14 MB | `gyousei-production.pre-subrogation-20261022.json` | 物上代位・代位系修正前 |
| 26 | 2026-10-24 21:06 | 6.14 MB | `gyousei-production.pre-learnerqa-20261024.json` | ⑨質問ノート初回導入前 |
| 27 | 2026-10-24 22:01 | 6.14 MB | `gyousei-production.pre-qa-hearing-20261024.json` | ⑨質問ノート（聴聞）追記前 |
| 28 | 2026-10-24 22:30 | 6.15 MB | `gyousei-production.pre-archiveurl-20261024.json` | 旧10年合格道場URL付与前 |
| 29 | 2026-10-24 22:42 | 6.16 MB | `gyousei-production.pre-qa-acquisition-20261024.json` | ⑨質問ノート追記前 |
| 30 | 2026-10-25 10:15 | 6.17 MB | `gyousei-production.pre-qa-demand-20261025.json` | ⑨質問ノート（催告）追記前 |
| 31 | 2026-10-25 10:30 | 6.17 MB | `gyousei-production.pre-demand-evidence-20261025.json` | ⑤出典追記前 |
| 32 | 2026-10-25 10:32 | 6.18 MB | `gyousei-production.pre-qa-demand2-20261025.json` | ⑨質問ノート追記前 |
| 33 | 2026-10-25 13:31 | 6.18 MB | `gyousei-production.pre-qa-demand3-20261025.json` | ⑨質問ノート追記前 |
| 34 | 2026-10-26 21:24 | 6.19 MB | `gyousei-production.pre-qa-false-rep-20261026.json` | ⑨質問ノート（虚偽表示）追記前 |
| 35 | 2026-10-26 21:24 | 6.20 MB | `gyousei-production.pre-hearing-classification-20261026.json` | 聴聞区分カード修正前 |
| 36 | 2026-10-26 21:40 | 6.20 MB | `gyousei-production.pre-priorityA-20261027.json` | 優先A追加前 |
| 37 | 2026-10-27 02:51 | 6.29 MB | `gyousei-production.pre-qa-invoker-20261027.json` | ⑨質問ノート（援用権者）追記前 |
| 38 | 2026-10-27 18:25 | 6.30 MB | `gyousei-production.pre-qa-invoker2-20261028.json` | ⑨質問ノート追記前 |
| 39 | 2026-10-28 01:44 | 6.31 MB | `gyousei-production.pre-qa-reg-20261028.json` | ⑨質問ノート（登記）追記前 |
| 40 | 2026-10-28 02:06 | 6.32 MB | `gyousei-production.pre-qa-capacity4-20261028.json` | ⑨質問ノート（行為能力）追記前 |
| 41 | 2026-10-28 11:38 | 6.32 MB | `gyousei-production.pre-payment-20261028.json` | 弁済カード修正前 |
| 42 | 2026-10-28 18:19 | 6.34 MB | `gyousei-production.pre-cardgap2-20261028.json` | カード不足補充2回目 |
| 43 | 2026-10-28 20:30 | 6.57 MB | `gyousei-production.pre-qa-capacity5-20261029.json` | ⑨質問ノート追記前 |
| 44 | 2026-11-02 22:02 | 6.74 MB | `gyousei-production.pre-gdlinks-20261103.json` | 合格道場リンク切替前 |
| 45 | 2026-11-08 10:24 | 7.46 MB | `gyousei-production.pre-meiji-20261109.json` | R8問1（明治行政裁判所）前 |
| 46 | 2026-11-09 05:34 | 7.48 MB | `gyousei-production.pre-foreigner-vote-20261109-061025.json` | R8問2（外国人地方選挙権）前 |
| 47 | 2026-11-09 06:47 | 7.51 MB | `gyousei-production.pre-foreigner-ss-20261109-065315.json` | R8問2（外国人社会保障）前 |
| 48 | 2026-11-09 06:53 | 7.54 MB | `gyousei-production.pre-detainee-20261109-071222.json` | R8問3（収容施設人権）前 |
| 49 | 2026-11-09 07:12 | 7.56 MB | `gyousei-production.pre-r8-20261109-072440.json` | R8本試験肢投入前 |
| 50 | 2026-11-09 07:24 | 7.58 MB | `gyousei-production.pre-r8q4-20261109-073332.json` | R8問4反映前 |
| 51 | 2026-11-09 07:33 | 7.59 MB | `gyousei-production.pre-role-20261109-075907.json` | 判例 role 投影前 |
| 52 | 2026-11-09 07:59 | 7.59 MB | `gyousei-production.pre-kenpo-roles-20261109.json` | 憲法全肢 role 付与前 |
| 53 | 2026-11-09 08:22 | 7.59 MB | `gyousei-production.pre-r8q5-20261109.json` | R8問5反映前 |

## 3. 整理の選択肢（おすすめは案A）

どの案でも **`production.sqlite3` と SQLite の退避ファイルには一切触らない**。削除はすべて `trash` でゴミ箱へ移す。

### 案A（おすすめ）：bundle の旧退避だけ整理し、直近5本を残す
- **残す**：`gyousei-production.pre-*.json` の新しい5本（#49〜#53、約38 MB）と、それ以外の SQLite・`authoring/`・`exam-2026/` はすべてそのまま。
- **ゴミ箱へ移す**：#1〜#48 の48本（**約273.7 MB 削減**）。
- 利点：bundle は派生物なのでリスクがほぼゼロで、今回の backlog(7) の本体（312 MB）を一番安全に片付けられる。

### 案B：案A に加えて、`backup-private-data.sh` を膨らませている `authoring/` 内の古い退避も整理する
- **追加で整理**：
  - `authoring/canonical/` の `explanation_cards.pre-*.json`（Git移行前の旧世代）と、古い `related_question_source.pre-*`（直近3本だけ残す）→ **約55 MB 削減**
  - `authoring/curation/card_frequency_2006_2025.pre-*`（直近3本だけ残す）→ **約9 MB 削減**
  - `authoring/question_slots/work_q9/*.pre-q9.json`（2本）→ **11.0 MB 削減**
  - `exam-2026/analysis/transcripts.pre-q*.json`（10本・0.4 MB）→ 削除または `backups/` へ移動（LAN配信対象外にする）
- 利点：合計 **約350 MB 削減**に加え、Mac外バックアップ（`scripts/backup-private-data.sh`）のアーカイブからも古い控えが消えて軽くなる。
- 注意：`authoring/canonical/` と `curation/` は非公開正本と同じフォルダにあるため、直近3世代は必ず残し、先に1回バックアップを取ってから行う。

### 案C：現状維持（何もしない）
- 合計約416 MB は Mac の容量に対して小さいため、当面は放置し、容量が気になったときにまとめて整理する。
- ただし `authoring/canonical` と `curation` の退避が毎回のMac外バックアップに入る状態は続く。
