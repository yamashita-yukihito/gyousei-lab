# 8. SQLiteを扱う時

> AGENTS.md から分けた決まり（2026-12-17に利用者の依頼で分けた。毎回の読み込みを減らすため）。**AGENTS.md と同じ効力を持つ正本**で、決まりの中身と節番号は分ける前のまま。この決まりを足す・直すときは、このファイルに書く。

- 稼働中DBを単純な `cp` でバックアップしない。SQLite backup APIまたは `.backup` を使う。
- Mac外バックアップは `scripts/backup-private-data.sh` が正本。GitHubにはソースしか入っていないため、
  カード正本はGitにもあるが、頻出度監査・⑤の出典・回答履歴はこの控えでしか守られていない。共有未マウント時の中止をやめる、
  世代削除を既定で有効にする、といった緩和をしない。暗号化しない方針は利用者の判断なので、
  勝手に暗号化を戻さない。代わりに、この控えをWeb公開領域や外部ストレージへ置かない。
  詳細は `HANDOFF.md` の3.1。
- schema変更前に整合性確認とバックアップを行い、失敗時の戻し方を明示する。
- **テーブルを作り直すと、そのテーブルに付いていた索引とトリガも一緒に消える。**
  CHECK制約はALTERで変えられないので作り直すしかないが、そのとき
  `card_marks_no_update` / `card_marks_no_delete`（追記型を守るトリガ）が外れる。
  外れると回答の履歴を書き換えられてしまう。
  **移行は `init_database()` のschema作成より前に走らせ**、後続の
  `CREATE INDEX / TRIGGER IF NOT EXISTS` に作り直させる。あとに置くと、
  「既にある」と判定されたあとなので作り直されない。移行後にトリガが戻っているかも確かめる。
  `tests/test_server.py` の `CardMarksMigrationTest` が、起動1回で移行が終わり
  UPDATE / DELETE が弾かれることを見ている。
- `production.sqlite3-wal` と `production.sqlite3-shm` を独立した正本として扱わない。
- 検証後に `PRAGMA quick_check` を実行する。
- 回答件数は利用により増えるため、`HANDOFF.md` の件数を固定期待値としてテストしない。
