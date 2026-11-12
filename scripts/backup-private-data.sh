#!/bin/bash
# 非公開データを Mac の外へ退避する。
#
#   scripts/backup-private-data.sh [出力先ディレクトリ] [--prune]
#
# 既定では古い世代を消さない。超過分を一覧表示するだけなので、消してよいと
# 判断したときに --prune を付けて実行する。
#
# 学習カードの正本は 2026-07-30 に Git リポジトリ（content/）へ移したので GitHub にもある。
# それ以外の頻出度監査・⑤の出典・回答履歴は Mac が壊れると戻せない。
# ここで守るのはその復元不能な部分で、カード正本も一緒に入れて単体で復元できるようにする。
#
# 中身には合格道場から取得した過去問原文と provider 解説が含まれる。保存先は
# LAN 内の Windows 共有であり、暗号化はしない方針（2026-07-29 に利用者が判断）。
# ただし Web 公開領域や外部ストレージへは置かないこと。

set -euo pipefail

RUNTIME="$HOME/.local/share/yuki-services/gyousei-lab"
# このスクリプトは <repo>/scripts/ にある。カード正本は <repo>/content/ にある。
SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEST=""
PRUNE=0
# --scheduled は launchd から繰り返し呼ばれる用。Windows のスリープ時刻が不定なので、
# 時刻を決め打ちにせず「書ける時に取る」方式にしてある。共有へ書けないときは
# 失敗ではなく「今回は取らない」として静かに抜ける。手で実行したときは従来どおり
# 大きな声で失敗する（利用者はその場で結果を見たいため）。
SCHEDULED=0
for arg in "$@"; do
    case "$arg" in
        --prune) PRUNE=1 ;;
        --scheduled) SCHEDULED=1 ;;
        *) DEST="$arg" ;;
    esac
done
DEFAULT_DEST="$HOME/mnt/win-new-folder/gyousei-lab-backup"
# 保存先を明示しなかったとき（＝既定のWindows共有へ書くとき）だけ、
# 本当にマウントされているかを確かめる。
REQUIRE_MOUNT=0
if [ -z "$DEST" ]; then
    DEST="$DEFAULT_DEST"
    REQUIRE_MOUNT=1
fi
KEEP=7
STAMP="$(date +%Y%m%d-%H%M%S)"
# 直近の控えがこの時間より新しければ、--scheduled のときは取らない。1日1本にするため。
STALE_HOURS=20
# 控えがこの時間より古いまま取れていないなら、--scheduled でも stderr へ出す。
# 静かに抜けるだけだと、2026-07-29〜08-13のように止まっていても気づけないため。
WARN_HOURS=72

log() { printf '%s %s\n' "$(date '+%H:%M:%S')" "$1"; }
die() { printf 'backup failed: %s\n' "$1" >&2; exit 1; }

# 最後に成功した時刻は Mac 側へ残す。共有が落ちていると保存先を読めないので、
# 「前回いつ取れたか」を保存先の中身から数えると、Windowsがスリープしている間じゅう
# 「1本も無い」と誤判定してしまう。
STATE_DIR="$HOME/Library/Logs/yuki-services/gyousei-lab"
LAST_OK="$STATE_DIR/last-backup-ok"

# 直近の成功から経過した時間。一度も成功していなければ非常に大きい値を返す。
backup_age_hours() {
    if [ ! -f "$LAST_OK" ]; then printf '%s\n' 999999; return; fi
    printf '%s\n' "$(( ($(date +%s) - $(stat -f %m "$LAST_OK")) / 3600 ))"
}

# --scheduled のときの「今回は取らない」。失敗ではないので終了コードは0にする。
# ただし控えが WARN_HOURS より古いままなら、stderr へ出して気づけるようにする。
skip_or_die() {
    if [ "$SCHEDULED" -ne 1 ]; then die "$1"; fi
    local age
    age="$(backup_age_hours)"
    if [ "$age" -ge "$WARN_HOURS" ]; then
        printf 'backup warning: 控えが約%s時間前から取れていない。%s\n' "$age" "$1" >&2
    else
        log "今回は取らない（$1）"
    fi
    exit 0
}

[ -d "$RUNTIME" ] || die "実行時データが見つからない: $RUNTIME"

# Windows が落ちていると共有が外れる。そのまま mkdir すると、同じパスの
# ローカルディレクトリへ書いてしまい「Mac外に控えがある」と誤認する。
# 親ディレクトリのデバイス番号が変わるかどうかでマウント境界を判定する。
# 定期実行のときは、まず頻度を見る。1日1本あれば足りるので、直近が新しければ
# 共有へ触らずに抜ける。Windows が起きている間に何本も作らないため。
if [ "$SCHEDULED" -eq 1 ]; then
    AGE_NOW="$(backup_age_hours)"
    if [ "$AGE_NOW" -lt "$STALE_HOURS" ]; then
        exit 0
    fi
fi

if [ "$REQUIRE_MOUNT" -eq 1 ]; then
    MOUNT_ROOT="$(dirname "$DEST")"
    if [ ! -d "$MOUNT_ROOT" ] \
        || [ "$(stat -f %d "$MOUNT_ROOT")" = "$(stat -f %d "$MOUNT_ROOT/..")" ]; then
        skip_or_die "$MOUNT_ROOT がマウントされていない。Windows側の共有を接続してから実行する。
（Mac内へ書いても Mac が壊れたときの備えにならないため、ここで止める）"
    fi
fi

mkdir -p "$DEST" 2>/dev/null || skip_or_die "出力先を作れない: $DEST"
[ -w "$DEST" ] || skip_or_die "出力先へ書き込めない: $DEST"

# 共有が「見えているのに書けない」状態を、ここで落とす。
# Windows がスリープすると smbfs の登録は残るので、上のマウント判定も [ -w ] も
# 通ってしまい、実際の I/O だけが失敗する。2026-08-13 に確認した時点で、自動実行の
# 直近15回のうち10回がこれで、SQLite のコピーと一時領域の作成を済ませたあと、
# 最後の tar 書き込みで初めて落ちていた。書いて読み戻し、往復させて即座に止める。
PROBE="$DEST/.write-probe.$$"
if ! { printf 'probe\n' >"$PROBE" 2>/dev/null && [ "$(cat "$PROBE" 2>/dev/null)" = "probe" ]; }; then
    /bin/rm -f -- "$PROBE" 2>/dev/null || true
    skip_or_die "$DEST は見えているが書き込めない。Windows側がスリープしていないか確かめる。
（共有の登録は残るため、マウントされているかどうかの判定だけでは検出できない）"
fi
/bin/rm -f -- "$PROBE" 2>/dev/null || true

WORK="$(mktemp -d "${TMPDIR:-/tmp}/gyousei-backup.XXXXXX")"
# 消すのは mktemp で自分が作った一時領域だけに限る。
# 出力先のバックアップ本体は、このスクリプトからは既定で消さない。
cleanup() { [ -n "${WORK:-}" ] && [ -d "$WORK" ] && /bin/rm -rf -- "$WORK"; }
trap cleanup EXIT

STAGE="$WORK/gyousei-lab-$STAMP"
mkdir -p "$STAGE"

# SQLite は稼働中なので単純な cp を使わない。backup API で整合したコピーを取る。
log "SQLite をバックアップAPIで取得"
/opt/homebrew/bin/python3.12 - "$RUNTIME/production.sqlite3" "$STAGE/production.sqlite3" <<'PY'
import sqlite3
import sys

source, target = sys.argv[1], sys.argv[2]
src = sqlite3.connect("file:" + source + "?mode=ro", uri=True)
dst = sqlite3.connect(target)
src.backup(dst)
dst.close()
src.close()

# 検査は書き込み可で開く。read-only で開くと WAL を畳めず、-wal と -shm が
# アーカイブへ残ってしまう。復元時に「どれが正本か」を迷わせるので、
# ここで 1 ファイルへまとめきる。本番DBではなくコピーに対する操作である。
check = sqlite3.connect(target)
result = check.execute("PRAGMA quick_check").fetchone()[0]
rows = check.execute("SELECT COUNT(*) FROM card_attempts").fetchone()[0]
marks = check.execute("SELECT COUNT(*) FROM card_marks").fetchone()[0]
check.execute("PRAGMA wal_checkpoint(TRUNCATE)")
# server.py は起動時に自分で WAL へ戻すので、控え側は DELETE でよい。
check.execute("PRAGMA journal_mode = DELETE")
check.close()
if result != "ok":
    raise SystemExit(f"quick_check が ok ではない: {result}")
print(f"  quick_check=ok card_attempts={rows} card_marks={marks}")
PY

log "復元不能なデータを集める"
# canonical: ⑤の出典。手で正誤を確かめたもので再生成できない。
# curation:  頻出度監査と類似候補の判断。人の判断が入っている。
# all_subjects: 合格道場からの取得結果。再取得は可能だが、提供が終われば戻せない。
# builds/ と backups/ は正本と SQLite から作り直せるので入れない。
# 2026-11-12に足したもの（3か月のあいだに増えた、手で確かめた・作り直せないデータ）：
# exam-2026: 令和8年度の本試験（問題用紙の写真・書き起こし・自分の解答）。撮り直せない。
# exam_practice: 本試験形式の練習の選定と検証（verify_*.json）。
# question_slots / finance_cards / archive_frequency: 過去問20年の調査結果。
for path in \
    "authoring/canonical" \
    "authoring/curation" \
    "authoring/all_subjects" \
    "authoring/incoming" \
    "authoring/exam_practice" \
    "authoring/question_slots" \
    "authoring/finance_cards" \
    "authoring/archive_frequency" \
    "exam-2026" \
    "analytics"
do
    if [ -e "$RUNTIME/$path" ]; then
        mkdir -p "$STAGE/$(dirname "$path")"
        cp -R "$RUNTIME/$path" "$STAGE/$path"
    fi
done

# 学習カードの正本はGitリポジトリ側にある（2026-07-30に移動）。GitHubにも push しているが、
# この控えだけで復元できる状態を保つため、ここでも一緒に取る。
CARD_SOURCE="${GYOUSEI_CARD_SOURCE:-$SOURCE/content/explanation_cards.json}"
if [ -f "$CARD_SOURCE" ]; then
    mkdir -p "$STAGE/content"
    cp "$CARD_SOURCE" "$STAGE/content/explanation_cards.json"
else
    printf 'カード正本が見つかりません: %s\n' "$CARD_SOURCE" >&2
    exit 1
fi
for file in "gyousei-production.json" "all-subject-inventory.json" "weakness-latest.json"; do
    [ -f "$RUNTIME/$file" ] && cp "$RUNTIME/$file" "$STAGE/$file"
done

cat > "$STAGE/RESTORE.md" <<EOF
# 復元手順

作成日時: $STAMP
作成元: $RUNTIME

## 中身

合格道場から取得した過去問原文と provider 解説を含む。**Web公開領域へ置かない。**

## 展開

\`\`\`bash
shasum -a 256 -c <(printf '%s  %s\\n' "\$(cat gyousei-lab-$STAMP.tar.gz.sha256)" gyousei-lab-$STAMP.tar.gz)
tar xzf gyousei-lab-$STAMP.tar.gz
\`\`\`

## 戻し方

1. \`~/.local/share/yuki-services/gyousei-lab/\` を作る。
2. 展開した \`authoring/\`、\`analytics/\`、各 json、\`production.sqlite3\` を置く。
3. 権限を \`0600\` にする。
4. \`PRAGMA quick_check\` を実行する。
5. アプリのソースは GitHub の \`yamashita-yukihito/gyousei-lab\` から取る。
6. 学習カードの正本 \`content/explanation_cards.json\` はソース側にある。
   GitHub から取ったものが最新なら、この控えの \`content/\` は使わなくてよい。
   GitHub が使えないときは、この控えの \`content/explanation_cards.json\` を
   ソースの同じ場所へ置く。
7. bundle は \`content/explanation_cards.json\` と \`authoring/\` から作り直せる。
   手順は \`docs/SESSION_HANDOFF_20260728.md\`。
EOF

log "tar でまとめる"
OUT="$DEST/gyousei-lab-$STAMP.tar.gz"
tar czf "$OUT" -C "$WORK" "gyousei-lab-$STAMP"
chmod 600 "$OUT" 2>/dev/null || true

# 復元前に壊れていないか確かめられるよう、ハッシュを別ファイルへ残す
shasum -a 256 "$OUT" | awk '{print $1}' > "$OUT.sha256"

# 書き込み先は共有越しなので、途中で切れていないかをここで確かめる。
log "検証: 書き出したtarを読めるか"
tar tzf "$OUT" > /dev/null || die "書き出したアーカイブを読めない"

EXPIRED="$(ls -1t "$DEST"/gyousei-lab-*.tar.gz 2>/dev/null | tail -n +$((KEEP + 1)) || true)"
if [ -n "$EXPIRED" ]; then
    COUNT="$(printf '%s\n' "$EXPIRED" | wc -l | tr -d ' ')"
    if [ "$PRUNE" -eq 1 ]; then
        log "古い世代を削除（$KEEP 世代を残す）"
        printf '%s\n' "$EXPIRED" | while read -r old; do
            [ -n "$old" ] || continue
            log "  削除: $(basename "$old")"
            /bin/rm -f -- "$old" "$old.sha256"
        done
    else
        log "$KEEP 世代を超えた古いバックアップが $COUNT 件ある（消していない）"
        printf '%s\n' "$EXPIRED" | while read -r old; do
            [ -n "$old" ] || continue
            log "  超過: $(basename "$old")"
        done
        log "消してよければ --prune を付けて実行する"
    fi
fi

# 最後に成功した時刻を Mac 側へ残す。次回の --scheduled はこれを見て頻度を決め、
# 取れていない期間が延びたときに警告を出す。共有が読めなくても判断できるようにするため、
# 保存先ではなくここへ置く。
mkdir -p "$STATE_DIR" 2>/dev/null || true
: > "$LAST_OK" 2>/dev/null || true

log "完了: $OUT （$(du -h "$OUT" | cut -f1)）"
