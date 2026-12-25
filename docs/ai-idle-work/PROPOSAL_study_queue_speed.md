# 提案 B5：「今日の学習」を開くと13秒待つのを直す（ついでに、見つかった2つも）

- 作成日: 2026-12-25（Claude Opus 5.6、放置用の136回目）
- 対象: `TASKS.md` B5（もとは B3 の気づき「`GET /api/study-queue` が遅い」）
- ステータス: **済み。2026-12-25 に利用者が案Aを選び、本番に入れてAPIを再起動した**（実測 13.1秒 → 0.23秒。結果は `LOG.md` の「利用者の返事：B5」）。下の本文は、入れる前に書いたもの
- 方針: `README.md` §4 のとおり、`server.py` の変更とサービスの再起動は自律ではしない。`study_queue.py` も、直しを効かせるには再起動が要るので同じ扱いにした。

## 1. 何が起きているか

「今日の学習」を開いたり、その中で絞り込みを変えたりするたびに、いまは約13秒待つ。
原因は計算の重さではない。次に解く日を決める部品（py-fsrs）が、カード1枚ごとに1ミリ秒の「待ち」を入れている。このサービスは Mac の背景扱いで動いているので、その待ちが1回約62ミリ秒に延び、これまでに解いた211枚ぶん積み重なって13秒になる。
解いたカードが増えるほど長くなる（454枚すべてを解くと約28秒の見込み）。
待ちを無くすと0.3秒以下になる。出てくるカード・期日・次の間隔は、1つも変わらない（写しで確かめた）。
調べる途中で、これまでに困った記録は無いが、直しておくとよい点が2つ見つかったので、案Aに入れた。

## 2. 直し方（おすすめは案A）

### 案A（おすすめ）：3つとも直して、APIを1回再起動する
- 「今日の学習」の待ちを、13秒から0.3秒以下にする（`study_queue.py`。部品に番号を渡すだけで、待ちが起きなくなる）。
- APIが止まっている間に押した回答を、あとで自動で送り直すようにする（`static/app.js`）。いまは、その回答は端末の中の「要確認データ」へ移され、APIが戻っても送られない。
- APIが同時に受け付けられる接続を、5本から128本に増やす（`server.py`）。いまは、画面をいくつも同時に開くと接続があふれ、読み込みに失敗することがある。

### 案B：13秒の待ちだけ直して、APIを1回再起動する
- あとの2つは、これまでの記録では困ったことが無い（下の「測ったこと」）ので、これでも足りる。

### 案C：いまは直さない
- 「今日の学習」の待ちは、解いたカードが増えるほど長くなる。「おまかせ」など、ほかの出題範囲では、この待ちは出ない（回答のあとの「次はいつか」に0.1〜0.3秒かかるだけ）。

## 3. 測ったこと

**待ちの原因**

- `fsrs/card.py` の `Card()` は、番号（`card_id`）を渡さずに作ると、番号の重なりを避けるために `time.sleep(0.001)` で待つ。`study_queue.py` は、解いたカード1枚につき1回、番号なしで `Card()` を作っている。
- 1ミリ秒の待ちにかかる時間は、ふつうに実行すると1.5ミリ秒、背景扱い（`taskpolicy -b`）だと62ミリ秒だった。サービスは launchd の `ProcessType` が `Background` になっている。
- DBの写しを背景扱いで動かすと、本番と同じ秒数になった（下の表）。待ちの回数 × 62ミリ秒とも合う。
- 2026-08-05 にこの機能を入れたとき（`a7e60e9`）からある。2026-12-14 の DB 接続の変更とは関係ない。前の気づきの「カード1枚あたり約30ミリ秒」は、範囲の全部のカードで割った数だった。正しくは、**解いたカード1枚あたり約62ミリ秒**。

**速さ**（写しのDB・背景扱い。本番の実測は、上から4つが 13.0秒・9.0秒・4.2秒・2.6秒）

| 呼び出し | 範囲の中の解いたカード | いま | 直したあと |
|---|---:|---:|---:|
| 今日の学習（全部） | 211枚 | 13.1秒 | 0.29秒（1回目）、0.1秒（2回目から） |
| 暗記ものだけ | 144枚 | 9.1秒 | 0.07秒 |
| 理解ものだけ | 67枚 | 4.2秒 | 0.04秒 |
| 憲法だけ | 43枚 | 2.6秒 | 0.04秒 |
| 使い方のページ（`study-guide.html`。4本を同時に呼ぶ） | — | 13.1秒 | 0.3秒 |
| 回答のあとの「次はいつか」（はじめてのカード） | — | 0.27秒 | 0.04秒 |

- 同じ口を使うのは、学習画面の「今日の学習」・`study-guide.html`・`schedule-2027.html`・`score-plan-2027.html`。
- 5通りの絞り込みで、出てくるカード・並び・期日・枚数が、直す前と完全に同じだった。回答のあとの「次はいつか」も、12枚で同じだった。

**APIが止まっている間の回答**

- 画面は、404などの4xxを「何度送っても通らない」と判断して、その回答の再送をやめる（`isPermanentCardAttemptError`）。ところが、APIが止まっている間に nginx が返すのは、502ではなく404（502用のページを探しに行き、そのファイルが無いため）。
- `app.js` の関数を取り出して Node で動かすと、止まっている間の回答は「要確認データ」へ移り、APIが戻っても送られなかった。直すと、端末に残り、APIが戻ったあとで送られた。APIが本当に断った回答（JSONの `error` が付く400など）の扱いは変わらない。
- nginx の記録（2026-05-30〜）では、ふつうのブラウザからの回答の保存が404や5xxになったことは一度も無い。**まだ起きたことは無い**。

**同時に受け付けられる接続**（写しのAPIへ同時につないだとき。各5回）

| 同時の本数 | いま（待ち行列5本） | 直したあと（128本） |
|---:|---:|---:|
| 4本 | 20回中20回成功 | 20回中20回成功 |
| 6本 | 30回中25回成功 | 30回中30回成功 |
| 12本 | 60回中25回成功 | 60回中60回成功 |
| 30本 | 150回中31回成功 | 150回中150回成功 |

- Python の `ThreadingHTTPServer` の既定が5本。あふれた接続は切られ、画面には404が返る。
- 本番の nginx の記録にある接続の失敗は、2026-07-26 の1件と、2026-12-25 の23件（どれも自律作業の画面確認で、ブラウザを2つ以上同時に動かしたとき）だけ。学習画面1枚が同時に呼ぶのは3本なので、ふだんの使い方で困っているわけではない。

## 4. 差分とテスト（`git apply` でそのまま当てられる）

新しいテスト2つ（`test_fsrs_cards_are_made_without_waiting`・`test_answers_are_kept_while_the_api_is_down`）は、いまのコードでは落ち、直したコードでは通る。直した写しで `tests/` の全395件が通った。

```diff
diff --git a/study_queue.py b/study_queue.py
--- a/study_queue.py
+++ b/study_queue.py
@@ -149,6 +149,17 @@ def _fsrs_modules():
     return Card, Rating, Scheduler
 
 
+def _new_fsrs_card(Card):
+    """FSRSのカードを、番号を渡して作る。
+
+    番号を渡さないと、ライブラリは番号の重なりを避けるために1ミリ秒待つ（fsrs/card.py）。
+    サービスは launchd の Background 扱いで動くので、macOS がこの待ちを約60ミリ秒に延ばし、
+    解いた枚数ぶん積み重なる（2026-12-25の実測で、211枚のとき13秒）。
+    番号は回答の記録（ReviewLog）へ写されるだけで、期日の計算には使われない。
+    """
+    return Card(card_id=0)
+
+
 def _parse_moment(value: object) -> datetime | None:
     if not isinstance(value, str) or not value.strip():
         return None
@@ -314,7 +325,7 @@ def _replay(
         rating_value = rating_for(
             bool(row["is_correct"]), confidence.get(row["event_id"])
         )
-        card = fsrs_cards.get(card_id) or Card()
+        card = fsrs_cards.get(card_id) or _new_fsrs_card(Card)
         card, _log = scheduler_for(reviewed_at).review_card(
             card, Rating(rating_value), review_datetime=reviewed_at
         )
@@ -375,7 +386,7 @@ def rating_previews(
     for label, value in (("again", 1), ("hard", 2), ("good", 3), ("easy", 4)):
         # 履歴から作った実体をそのまま複製して1手進める。段階（learning / review /
         # relearning）もそのまま持つので、実際に選んだときと同じ日が出る。
-        card = copy.deepcopy(current) if current is not None else Card()
+        card = copy.deepcopy(current) if current is not None else _new_fsrs_card(Card)
         moved, _log = scheduler.review_card(card, Rating(value), review_datetime=moment)
         gap = min(moved.due, exam_at.astimezone(timezone.utc)) - moment
         minutes = max(1, round(gap.total_seconds() / 60))
diff --git a/server.py b/server.py
--- a/server.py
+++ b/server.py
@@ -3864,10 +3864,19 @@ class ProductionHandler(BaseHTTPRequestHandler):
             super().log_message(format_string, *args)
 
 
+class LabHTTPServer(ThreadingHTTPServer):
+    """受け付け待ちの列を長くした ThreadingHTTPServer。
+
+    既定の列は5本で、画面をいくつも同時に開くとあふれる。あふれた接続は切られ、画面の読み込みが失敗する。
+    """
+
+    daemon_threads = True
+    request_queue_size = 128
+
+
 def main() -> None:
     init_database()
-    server = ThreadingHTTPServer((HOST, PORT), ProductionHandler)
-    server.daemon_threads = True
+    server = LabHTTPServer((HOST, PORT), ProductionHandler)
     server.serve_forever()
 
 
diff --git a/static/app.js b/static/app.js
--- a/static/app.js
+++ b/static/app.js
@@ -3156,7 +3156,10 @@
     return true;
   }
 
+  // 何度送っても通らない回答か。APIが断るときは、必ず {"error": …} のJSONが付く。
+  // APIが止まっている間は、nginx がJSONでない404を返す。それは「いまは送れない」だけなので、残して送り直す。
   function isPermanentCardAttemptError(error) {
+    if (!(error && error.payload && error.payload.error)) return false;
     const status = Number(error && error.status);
     return status >= 400 && status < 500 && status !== 408 && status !== 429;
   }
diff --git a/tests/test_study_queue.py b/tests/test_study_queue.py
--- a/tests/test_study_queue.py
+++ b/tests/test_study_queue.py
@@ -17,6 +17,7 @@ import sys
 import tempfile
 import unittest
 import uuid
+from unittest import mock
 from datetime import datetime, timedelta, timezone
 from pathlib import Path
 
@@ -487,6 +488,22 @@ class StudyQueueTest(unittest.TestCase):
             f"想定外の py-fsrs {version}。requirements-runtime.txt と揃えてください",
         )
 
+    def test_fsrs_cards_are_made_without_waiting(self) -> None:
+        """番号なしの Card() は1ミリ秒待つ。Background のサービスでは約60ミリ秒に延びて、枚数ぶん積み重なる。"""
+        self.attempt("card-1", True, BASE)
+        with mock.patch(
+            "fsrs.card.time.sleep",
+            side_effect=AssertionError("Card() を番号なしで作っている"),
+        ):
+            self.study_queue.build_queue(
+                self.connection, [{"id": "card-1"}, {"id": "card-2"}],
+                now=BASE + timedelta(days=3),
+            )
+            for card_id in ("card-1", "card-2"):
+                self.study_queue.rating_previews(
+                    self.connection, card_id, now=BASE + timedelta(days=3)
+                )
+
     def test_limit_bounds_the_queue(self) -> None:
         for index in range(5):
             self.attempt(f"card-{index}", False, BASE)
diff --git a/tests/test_static_contract.py b/tests/test_static_contract.py
--- a/tests/test_static_contract.py
+++ b/tests/test_static_contract.py
@@ -150,7 +150,7 @@ const console = {{ warn() {{}} }};
 const normalizeProgress = (raw) => raw;
 const sent = [];
 async function postJson(url, payload) {{
-  if (payload.eventId === "e2") {{ const e = new Error("conflict"); e.status = 409; throw e; }}
+  if (payload.eventId === "e2") {{ const e = new Error("conflict"); e.status = 409; e.payload = {{ error: "conflict" }}; throw e; }}
   if (payload.eventId === "e4") throw new TypeError("network down");
   sent.push(payload.eventId);
   return {{}};
@@ -169,6 +169,30 @@ const state = {{ pendingAttempts: ["e1", "e2", "e3", "e4", "e5"].map((eventId) =
     && countPendingFailedAttempts() === 1;
   if (!ok) {{ process.stderr.write(JSON.stringify({{ sent, left, stored, quarantined }})); process.exit(1); }}
 }})();
+"""
+        completed = subprocess.run(
+            ["/opt/homebrew/bin/node", "-e", script],
+            check=False,
+            capture_output=True,
+            text=True,
+        )
+        self.assertEqual(completed.returncode, 0, completed.stderr)
+
+    def test_answers_are_kept_while_the_api_is_down(self) -> None:
+        """APIが止まっている間は、nginx がJSONでない404を返す。回答を退けず、残して送り直す。"""
+        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
+        start = source.index("  function isPermanentCardAttemptError(error)")
+        permanent = source[start:source.index("\n  }\n", start) + 5]
+        script = permanent + """
+const cases = [
+  [{ status: 404, payload: null }, false],
+  [{ status: 400, payload: { error: "invalid" } }, true],
+  [{ status: 429, payload: { error: "busy" } }, false],
+  [{ status: 500, payload: { error: "internal server error" } }, false],
+  [new TypeError("network down"), false],
+];
+const wrong = cases.filter(([error, expected]) => isPermanentCardAttemptError(error) !== expected);
+if (wrong.length) { process.stderr.write(JSON.stringify(wrong)); process.exit(1); }
 """
         completed = subprocess.run(
             ["/opt/homebrew/bin/node", "-e", script],
```

## 5. 入れる手順と、戻し方

1. 作業ツリーが clean なことを確かめ、上の差分を当てる。`app.js` を変えるので、`APP_VERSION` と `index.html` の版も上げる（`AGENTS.md` §7）。案B なら、`study_queue.py` と `tests/test_study_queue.py` の部分だけを当てる。
2. `tests/` を全部流す（案A なら395件、案B なら394件）。
3. 利用者がカードを解いていない時を選ぶ（止まっている数秒の間に押した回答は、前から開いている画面では送り直されない）。
4. 再起動の前に、`/api/study-queue?limit=200&newLimit=30` の `cardIds` と `items` の `due` を控える。
5. `launchctl kickstart -k "gui/$(id -u)/com.yuki.gyousei-lab"` で再起動し、`/health` を見る。
6. 同じ呼び出しで、`cardIds` と `due` が控えと同じこと、1秒かからないことを確かめる。
7. `docs/rules/study-queue.md` に「FSRSの `Card()` は番号を渡して作る」の1行を足し、コミット・push する。

戻すときは、そのコミットを `git revert` して、もう一度再起動する。DBにもカードにも触らないので、回答履歴には影響しない。

## 6. 採らなかった直し方

- **サービスの背景扱いをやめる**（launchd の `ProcessType` を変える）：待ちは短くなるが、0.4秒ほど残る。Mac の設定の変更が要り、CPUの使い方も変わる。
- **計算した結果を保存しておく**：「FSRSの状態を保存しない」という決まり（`docs/rules/study-queue.md`）に反する。待ちが無くなれば、保存する必要も無い。
- **py-fsrs の版を変える**：期日が変わるおそれがあるので、版は固定してある。
- **nginx に502用のページを置く**：404の件はこれでも直るが、ほかのサービスと共通の設定なので、画面の側で直す。

## 7. 推定と、確かめていないこと

- 「454枚すべてで約28秒」は、1枚62ミリ秒を掛けた推定。
- 背景扱いで待ちが延びるのは実測で、macOS の中のどの仕組みによるかは調べていない。
- 直した版を、本番のサービスとして動かしてはいない（背景扱いにした写しで確かめた）。
- APIを本当に止めて、画面から回答を送る試しはしていない（関数だけを取り出して動かした）。
