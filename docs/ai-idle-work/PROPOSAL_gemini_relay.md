# 提案 B4：Gemini との併用・交代設計（Web版 Gemini 分業とローカル自動交代）

- 作成日: 2026-12-14（Mac 側 AI・利用者の承認を受けて新規作成）
- 対象: `TASKS.md` B4（Gemini との交代）
- 経緯: 2026-12-12 に利用者が「今回は Claude だけ」として案に残した B4（Claude が枠切れで止まっている間に Gemini に作業させる仕組み）について、Web版 Gemini（Neon）との実運用も踏まえて設計案を整理した。
- ステータス: **2026-12-14 より案A（役割分担＋固定フォルダ `~/mnt/win-new-folder/Mac/gyousei-inbox` による Web版 Gemini 分業）を先行運用開始。**

## 1. 解きたい課題

複数AI（Claude Code / Antigravity / Web版 Gemini）で作業を進める場合、従来の `TASKS.md` の `【作業中 …】` 文字列印だけでは次のリスクを防ぎきれない。

1. **同一ファイル・非公開データの同時編集競合**：`content/explanation_cards.json`・`static/`・`~/.local/share/yuki-services/gyousei-lab/authoring/`・`ship.sh` を同時に触ると破損や巻き戻りが起きる。
2. **起動契機の違い**：Web版 Gemini はローカル実行環境を持たないため `git push` やテスト実行ができず、ローカル `agy -p` 交代では枠切れ検知と排他ロックが必要になる。

## 2. 選択肢

### 案A（おすすめ・2026-12-14 運用開始）：役割分担＋固定フォルダ（`~/mnt/win-new-folder/Mac/gyousei-inbox`）での Web版 Gemini 分業

- **仕組み**：
  - **Web版 Gemini（Neon）**：Public リポジトリ（GitHub）＋ Web 検索だけで完結する **横断監査（T4 等）・新規カードの独立クロスチェック・外部過去問サイトでの原典裏取り・改善提案** を担当し、成果物を Windows 側共有フォルダ（Mac マウント `~/mnt/win-new-folder/Mac/gyousei-inbox`）へ置く。
  - **Mac 側 AI（Antigravity / Claude Code）**：inbox の成果物を実データで裏取りしたうえで、非公開データ統合・カード追加・`server.py` / `tests/` 修正・`ship.sh`・テスト実行・`git push` を担当する。
  - 次回依頼・引き継ぎ用のメモ（`LETTER_TO_WEB_GEMINI_*.md`）も同フォルダへ置く。
- **利点**：
  - Web版 Gemini 枠を有効活用しつつ、リポジトリや非公開データへの同時書き込みが**構造上ゼロ**になる。
  - リモート MCP サーバー公開・認証管理などのセキュリティリスクと運用手間が不要。
  - Mac 側で取り込み前に誤記・ファイル取り違えを止められる。
- **注意点**：
  - Web版は最新の `main` を読ませること（Mac 側が更新した直後は差が出る場合がある）。
  - zip 生成前に「全ファイルの見出しが重複していないこと」「令和8年度原文・個人情報を含めないこと」を自己確認する。

### 案B（ローカル完全自動交代）：`mkdir` アトミックロック＋`agy -p` 交代

- **仕組み**：
  - 非公開データ領域 `~/.local/share/yuki-services/gyousei-lab/idle-work.lock` を `mkdir`（POSIX の原子的ディレクトリ作成）で確保し、中に `owner`（`claude` / `agy`）・`pid`・`started_at`（12時間超で陳腐化回収）を書き込む。
  - 定期実行ラッパーが Claude Code の枠切れ終了／ログを検知したときだけロックを引き継ぎ、`agy -p`（1回実行）を起動して Gemini 枠へ切り替える。
- **利点**：完全放置で Claude と Google Antigravity の両方のローカル枠を順番に使い切れる。
- **注意点**：枠切れ出力の判定維持、異常終了時のロック回収、LaunchAgent 設定が増える。ローカルの Claude 枠を再び放置運用に戻す段階になってから検討すればよい。

### 案C（手動切替のみ）

- 自動交代は組まず、枠切れ時に利用者が手動で Antigravity CLI または Claude Code を起動する。保守コストは最小だが、長時間の完全放置リレーはできない。

## 3. まとめ

- 当面の併用運用としては **案A（固定フォルダ分業）をすでに採用・運用開始済み**。
- ローカルで「Claude の放置枠切れ後に Antigravity を自動で繋ぎたい」という要望が出た段階で、**案B（`mkdir` アトミックロック＋`agy -p`）** を追加実装するか判断する。
