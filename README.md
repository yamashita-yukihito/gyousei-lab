# 行政書士 過去問ラボ

1人の利用者がLAN内で使う、行政書士試験の学習サービスです。主役は○×学習カードで、
過去問は本番での聞かれ方を確かめるための参照用です。回答履歴はMac内のSQLiteに保存します。

## 今の状態（2026-12-17時点）

- 令和8年度（2026-11-08）は受験済み。次の目標は令和9年度（2027-11-14見込み）で、
  計画の正本は `static/plan-2027.html`。
- 令和8年度の本試験の1問ずつ分析（`static/exam-analysis-2026/`。決まりは `docs/rules/exam-analysis.md`）は、
  利用者が問題の写真を渡したときに進める。どこまで済んだかは `analysis.json` の `questions` で確かめる。
- 2026-12-10からは、余ったトークンでの自律作業（`docs/ai-idle-work/`）で、来年向けのカードを足している。
- 残作業（利用者が「あとでやる」と決めた作業）の正本は、`static/exam-analysis-2026/analysis.json` の
  `backlog` と、各問の `actions` の `status: "memo"`。画面は本試験の分析ページの「作業メモ」欄。
- `HANDOFF.md` と `ARCHITECTURE.md` の本文には、2026年8月時点の件数や、令和8年度の試験までの計画が残っている。
  今の件数は `content/explanation_cards.json`、稼働中のbundleは `/health` で確かめる。

## 件数

直近10年の過去問は全6科目569問を掲載しています。○×学習カードも
全6科目450件がそろいました（行政法191、基礎知識49、民法118、憲法51、
商法・会社法28、基礎法学13）。カードは`learningType`で**暗記もの319枚／理解もの131枚**に分けてあります。

頻出度監査の非公開正本（`curation/card_frequency_2006_2025.json`）はカードと同じ件数で、
ID集合が一致しています（`tests/test_card_frequency_audit.py`）。集計範囲は平成18年度〜令和8年度です
（令和8年度は本試験の分析を終えた問まで。`docs/rules/card-selection.md`）。

この節の数字は `tests/test_doc_card_counts.py` が実データと照らし合わせている。カードを足したら同じ作業で直す。

## AI向けドキュメント

毎回読むのは `AGENTS.md`（自動で読み込まれる）とこのREADMEだけ。ほかは、その作業に関わる節だけ読む
（どの作業でどれを読むかは `AGENTS.md` §1 と §5 の表）。

- `AGENTS.md`: 毎回守る作業ルールの正本。配置・URL・確認のコマンドもここ（`CLAUDE.md` はそのシンボリックリンク）
- `docs/rules/`: 作業別・機能別の決まり（AGENTS.md から分けた正本。触る作業のファイルだけ読む）
- `ARCHITECTURE.md`: AI向けの全体構成・データフロー・APIの一覧。§11のロードマップは令和8年度の試験までの計画で、終わっている
- `HANDOFF.md`: VPS版からの経緯、現行仕様、問題追加ルール、既知の課題。冒頭の日付つきの追記は作業の記録
- `authoring/README.md`: 問題取得、頻出度・類似候補、bundle生成
- `docs/archive/`: 終わった依頼・受け渡し・調査の資料（ふだんは読まない）

人間向けの説明は、ラボ内の `/services/gyousei-lab/` の下にある。全体構成図は `architecture.html`、
使い方は `study-guide.html`、得点設計は `score-plan.html`（令和8年度）と `score-plan-2027.html`（令和9年度）。

## データ

`gyousei-production.json`（問題・解説・AI監査・類似候補を含む読み取り専用バンドル）と
`production.sqlite3`（回答履歴・学習カード履歴・類似問題の判断）は `~/.local/share/yuki-services/gyousei-lab/` にあり、
Gitへ入れない。APIは標準ライブラリと py-fsrs だけで動く（版は `requirements-runtime.txt` で固定。仮想環境は使わない）。
「今日の学習」・習得済み・弱点分析の仕組みの説明は `docs/rules/study-queue.md` の末尾。
