# 7 編集と検証（追加の手順）

> AGENTS.md から分けた決まり（2026-12-17に利用者の依頼で分けた。毎回の読み込みを減らすため）。**AGENTS.md と同じ効力を持つ正本**で、決まりの中身と節番号は分ける前のまま。この決まりを足す・直すときは、このファイルに書く。§7 の決まり・基本確認・問題生成コードの確認・API再起動は AGENTS.md に残してある。

全分野データ件数の再生成:

```bash
cd ~/dev/yuki-services/apps/gyousei-lab/authoring
export GYOUSEI_DATA_ROOT="$HOME/.local/share/yuki-services/gyousei-lab/authoring"
/opt/homebrew/bin/uv run gyousei-dataset-inventory
install -m 0600 \
  "$GYOUSEI_DATA_ROOT/all_subjects/data_inventory.json" \
  "$HOME/.local/share/yuki-services/gyousei-lab/all-subject-inventory.json"
```

`all-subject-inventory.json` は問題文・取得元解説・内部パスを含まない集計専用コピー。rawやprovider解説をruntime直下へ代用コピーしない。

launchd plistを変更する場合は、リポジトリ側
`~/dev/yuki-services/deploy/macos/launchd/com.yuki.gyousei-lab.plist`
とインストール済み
`~/Library/LaunchAgents/com.yuki.gyousei-lab.plist`
の両方を同期し、反映後にhashを比較する。

設定とUIの追加確認:

```bash
plutil -lint ~/dev/yuki-services/deploy/macos/launchd/com.yuki.gyousei-lab.plist
/opt/homebrew/bin/nginx -t
diff -u \
  ~/dev/yuki-services/deploy/macos/nginx/yuki-services.locations.conf \
  /opt/homebrew/etc/nginx/locations/yuki-services.conf
~/dev/yuki-services/scripts/chrome-screenshot-mac.sh \
  http://192.168.10.102:8080/services/gyousei-lab/ \
  /tmp/gyousei-lab.png
```
