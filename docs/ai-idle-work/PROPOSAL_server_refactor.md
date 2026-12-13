# 提案 B3：`server.py` の改善案（DB接続クローズ修正と段階的モジュール分離）

- 作成日: 2026-12-13（Web版 Gemini による静的解析・設計提案）
- 対象: `TASKS.md` B3（`server.py` の改善）
- ステータス: **2026-12-14 利用者の委任により案A（`db_session()` による DB 接続クローズ確実化）を採用・実装・テスト通過・launchd 再起動確認済み**
- 方針: **この提案の作成時点では `server.py` を変更していない**（`docs/ai-idle-work/README.md` §4 に従い、利用者が案を選んでから Mac 側で反映・再起動する）。

## 1. 現状の診断（3,863行）

`server.py` は全体として堅牢に書かれている（`PRAGMA foreign_keys = ON`、`busy_timeout = 10000`、`trusted_schema = OFF`、`WRITE_LOCK` / `CARD_EDIT_LOCK`、bare `except` 0件、`ThreadingHTTPServer` 使用）。
一方で、長期運用・保守の観点から次の **2つの明確な課題** が見つかった。

### 課題1（バグ予防・優先度高）：SQLite 接続が明示的に `close()` されていない
- `server.py` L1107 の `connect()` は `sqlite3.Connection` をそのまま返しており、**全19か所の呼び出し元すべてが `with connect() as connection:` を使っている**（`contextlib.closing` も `.close()` も 0件）。
- Python の `sqlite3.Connection.__exit__()` は **トランザクションの commit / rollback しか行わず、接続（ファイルディスクリプタ）を閉じない**。
- 現在は CPython の参照カウントによる即時 GC に依存しているため表面化しにくいが、例外トレースバック保持や `ThreadingHTTPServer` 下での高頻度アクセス時に FD リークや WAL チェックポイント遅延の原因になる。

### 課題2（保守性・優先度中）：単一ファイル 3,863行への責務集中
1ファイルに 6 つの責務が同居しており、100〜290行超の巨大関数が複数存在する。

| 関数 / クラス | 行数 | 主な責務 |
|---|---:|---|
| `ProductionHandler` (`do_GET` 152行 / `do_POST` 94行) | 335 | HTTP ルーティング・JSON 応答 |
| `init_database` | 290 | SQLite スキーマ初期化・マイグレーション |
| `card_progress_statistics` | 203 | 学習進捗集計 |
| `_weakness_public_projection` | 194 | 弱点分析の公開用プロジェクション |
| `BundleCatalog` | 192 | バンドル読み込み・リロード管理 |
| `add_card_attempt` / `add_card_mark` / `add_similarity_decision` | 172 / 143 / 150 | 各種書き込みトランザクション |
| `_project_inventory` | 165 | データ在庫 API 集計 |
| `study_queue_response` | 158 | 「今日の学習」キュー生成 |

## 2. 改善の選択肢（おすすめは案A→必要に応じて案B）

どの案でも **全19エンドポイントの URL・JSON 形式・`tests/test_server.py` の互換性は 100% 維持** する。

### 案A（最小・即効、おすすめ）：DB 接続クローズの確実化だけ先行修正する
- **変更内容**: `connect()` とは別に `@contextmanager` な `open_db()`（または `with contextlib.closing(connect()) as connection:` と `with connection:` の組み合わせ）を導入し、全19か所で確実に `connection.close()` が走るようにする。
- **変更規模**: `server.py` 内の約25行のみ。
- **利点**: 挙動変更リスクがほぼゼロで、長時間稼働する常駐プロセス（launchd）の FD・WAL 安定性が確実に上がる。テストは既存の `tests/test_server.py` がそのまま通る。
- **注意点**: 3,863行のファイル分割は行わない。

```python
from contextlib import contextmanager

@contextmanager
def db_session():
    connection = connect()
    try:
        with connection:
            yield connection
    finally:
        connection.close()
```

### 案B（中規模・保守性向上）：案Aに加えて、純粋な集計・DB層を3モジュールへ分離する
- **変更内容**: 案Aの修正に加え、副作用が少なく分離しやすい 3 領域を別ファイルへ切り出し、`server.py` から re-export する（既存テストの `import server` 互換を維持）。
  1. `db_schema.py`: `CARD_MARKS_DDL`・`init_database()`（約350行）
  2. `bundle_catalog.py`: `BundleSnapshot`・`BundleCatalog`・`_project_inventory`（約400行）
  3. `progress_stats.py`: `card_progress_statistics`・`_weakness_public_projection`（約450行）
- **利点**: `server.py` が約2,600行までスリムになり、HTTP 層と集計・DB 層の見通しが良くなる。今後の AI 作業時のコンテキスト消費も減る。
- **注意点**: 変更ファイル数が増えるため、反映後に `tests/test_server.py` 全件と実機 `/health`・画面操作の確認が必要。

### 案C：現状維持（今回は `server.py` を触らない）
- 受験直前期・本試験分析の並行中はサーバー再起動リスクを一切取らず、課題1・2とも記録だけ残して 2027年2月以降に着手する。

## 3. 利用者に決めてほしいこと
- **案A（DB接続クローズだけ安全に直す）／案B（案A＋3モジュール分離）／案C（2027年2月以降まで見送る）** のどれにするかを選んでください。
