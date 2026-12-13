# 独立監査レポート：新規追加カード35枚（367〜401枚目）

- 監査日: 2026-12-13（Web版 Gemini による独立クロスチェック。2026-12-14 Mac側裏取り・反映済み：優先度1の e-Gov URL 5件へ `?occasion_date=20260401` を補完）
- 対象: T2完了（366枚目・2026-12-11）以降に A7 / A9 で追加された35枚（`min-obligation-creditor-subrogation-specific-001` 〜 `gyo-aia-succession-001`）
- 基準: `AGENTS.md` §5・§5.3、2026-04-01現行法、T6（主語・相手の明確さ）、補助ファイル整合性

## 1. 結論サマリー

| 項目 | 結果 |
|---|---|
| 法的誤り・○×反転を要する指摘 | **0件**（全35枚、2026-04-01現行法・判例と整合） |
| 装飾記法（`==`/`**`/`%%`/`__`/`@@`/`!!`）の不整合 | **0件** |
| `crossFieldComparisons` の参照切れ（全401枚含む） | **0件** |
| `variants`（`a`/`b`/`c`）・`correction` 欠落 | **0件** |
| 軽微な修正推奨（e-Gov URL の基準日パラメータ漏れ） | **2枚（計5 URL）** |
| 読みやすさ・整備の検討メモ | **2点**（長文バリアント1件、暗記マップ掲載確認） |

※特に注意して裏取りした点：
- `con-soc-public-worker-strike-001` の「国家公務員法110条1項16号（あおり行為処罰）」は、令和4年刑法等改正整理法による号ズレ反映後の現行条文（旧17号→現16号）として**正確**であることを e-Gov・衆議院制定法文で確認済み。
- `min-family-legitimacy-denial-action-001` の「嫡出否認の訴え：父は子の出生を知った時から3年以内（改正前は1年）」は令和4年改正民法777条1号（2024年4月施行）と一致。
- `gyo-litigation-formal-party-action-001` の「補償額6か月（133条2項）／収用そのもの3か月（133条1項）」は現行土地収用法133条と一致。

## 2. 修正推奨・検討メモ一覧

### 優先度1：e-Gov URL の `?occasion_date=20260401` 補完（2枚・計5件）
ラベルには「2026年4月1日基準」とあるが、他33枚と異なり URL 末尾の `?occasion_date=20260401` が抜けている（将来の法改正後に開くと現行版へ遷移して基準日とズレる恐れがある）。

1. **`con-soc-labor-union-control-001`**
   - `https://laws.e-gov.go.jp/law/321CONSTITUTION` → `?occasion_date=20260401` を付与（憲法は不変だが他カードと表記統一）
2. **`con-soc-public-worker-strike-001`**
   - `https://laws.e-gov.go.jp/law/321CONSTITUTION` → `?occasion_date=20260401` を付与
   - `https://laws.e-gov.go.jp/law/322AC0000000120`（国家公務員法）→ `?occasion_date=20260401` を付与
   - `https://laws.e-gov.go.jp/law/325AC0000000261`（地方公務員法）→ `?occasion_date=20260401` を付与
   - `https://laws.e-gov.go.jp/law/327AC0000000289`（地公労法）→ `?occasion_date=20260401` を付与

### 優先度2：読みやすさ（T6 観点）の軽微な確認（1枚）
- **`gyo-aps-purpose-001`（行政手続法の目的）**: `variants.b` が 256文字あり、新規35枚の中で突出して長い。内容自体は正確だが、スマホでの一読性を高めるなら2文程度に整理する余地あり（結論は変えない）。

### 優先度3：他ページとの掲載確認（情報共有のみ）
- 新規35枚はすべて各科目マップ（`static/*-map/content.md`）に登録済み。
- 一方、`static/memorize-map/content.md` に掲載されているのは2枚（`gyo-litigation-formal-party-action-001`・`gyo-legislation-order-issuers-001`）のみ。暗記マップは厳選方針のため意図通りであれば対応不要だが、期間や区別を暗記する系（例：`gyo-aia-succession-001`、`gyo-act-civil-servant-appeal-001`、`min-family-legitimacy-denial-action-001`）を載せるかは次回確認の余地あり。

## 3. 全35枚の監査チェックリスト

| # | カードID | 科目 | 正誤 | 法令・判例 | 記法・整合 | 所見 |
|---:|---|---|---:|---|---|---|
| 1 | `min-obligation-creditor-subrogation-specific-001` | 民法 | ○ | OK | OK | 423条の7・605条の4との対比明確 |
| 2 | `min-general-apparent-agency-beyond-authority-001` | 民法 | × | OK | OK | なりすまし・日常家事761条類推とも正確 |
| 3 | `gyo-litigation-formal-party-action-001` | 行政法 | × | OK | OK | 土地収用法133条1〜3項の区別明確 |
| 4 | `min-obligation-fraudulent-act-revocation-effect-001` | 民法 | × | OK | OK | 424条の6〜9の整理正確 |
| 5 | `min-obligation-fraudulent-act-specific-claim-001` | 民法 | × | OK | OK | 最大判昭36.7.19・最判昭53.10.5整合 |
| 6 | `min-general-prescription-ownership-intent-001` | 民法 | × | OK | OK | 最判昭58.3.24の2類型明確 |
| 7 | `min-obligation-monetary-debt-special-rules-001` | 民法 | ○ | OK | OK | 419条・法定利率基準正確 |
| 8 | `min-contract-sale-earnest-money-001` | 民法 | × | OK | OK | 557条1項ただし書（2017年改正反映）正確 |
| 9 | `min-tort-self-defense-necessity-001` | 民法 | × | OK | OK | 720条1項・2項の具体例が分かりやすい |
| 10 | `min-family-legitimacy-denial-action-001` | 民法 | × | OK | OK | 令和4年改正（3年）反映済み |
| 11 | `min-contract-gift-unwritten-rescission-001` | 民法 | × | OK | OK | 550条「解除」表記・履行済み基準正確 |
| 12 | `min-tort-comparative-negligence-001` | 民法 | ○ | OK | OK | 事理弁識能力・被害者側過失・素因減額正確 |
| 13 | `min-tort-supervisor-liability-001` | 民法 | × | OK | OK | 最判平28.3.1（JR東海事件）正確 |
| 14 | `con-soc-labor-union-control-001` | 憲法 | × | OK | URL軽微 | e-Gov URL に基準日パラメータ追加推奨 |
| 15 | `con-soc-public-worker-strike-001` | 憲法 | × | OK | URL軽微 | 110条1項16号は現行法一致。e-Gov URL 4件に基準日追加推奨 |
| 16 | `gyo-act-tax-investigation-001` | 行政法 | × | OK | OK | 国税通則法74条の8・川崎民商・最決平16.1.20整合 |
| 17 | `gyo-act-police-inspection-001` | 行政法 | × | OK | OK | 米子銀行強盗・最決昭55.9.22整合 |
| 18 | `gyo-act-investigation-general-001` | 行政法 | × | OK | OK | 行政手続法3条1項14号正確 |
| 19 | `gyo-act-public-right-succession-001` | 行政法 | × | OK | OK | 朝日訴訟・公営住宅・被爆者手当の対比正確 |
| 20 | `gyo-act-illegality-succession-001` | 行政法 | × | OK | OK | 最判平21.12.17（安全認定→建築確認）正確 |
| 21 | `gyo-act-ex-officio-cancellation-001` | 行政法 | × | OK | OK | 最判平28.12.20・最判昭43.11.7整合 |
| 22 | `gyo-act-cancellation-vs-withdrawal-001` | 行政法 | × | OK | OK | 成立時瑕疵 vs 後発事情の区別明確 |
| 23 | `gyo-act-non-alterability-001` | 行政法 | × | OK | OK | 最判昭29.1.21整合 |
| 24 | `gyo-act-legal-reservation-001` | 行政法 | ○ | OK | OK | 侵害留保説の具体例正確 |
| 25 | `gyo-aps-purpose-001` | 行政法 | ○ | OK | 長文メモ | `variants.b` が256文字（任意で簡潔化検討） |
| 26 | `gyo-act-public-property-prescription-001` | 行政法 | × | OK | OK | 最判昭51.12.24（黙示の公用廃止）正確 |
| 27 | `gyo-litigation-road-designation-001` | 行政法 | × | OK | OK | 最判平14.1.17 vs 最判昭57.4.22対比明確 |
| 28 | `gyo-legislation-order-issuers-001` | 行政法 | × | OK | OK | 政令・内閣府令・省令・規則の制定者正確 |
| 29 | `gyo-act-national-organ-001` | 行政法 | × | OK | OK | 国家行政組織法1条・3条、内閣府・デジタル庁除外正確 |
| 30 | `gyo-aps-civil-servant-exemption-001` | 行政法 | × | OK | OK | 行政手続法3条1項9号・国公法89/90条整合 |
| 31 | `gyo-act-civil-servant-status-discipline-001` | 行政法 | × | OK | OK | 分限（78条）vs 懲戒4種（82条）正確 |
| 32 | `gyo-act-civil-servant-criminal-trial-001` | 行政法 | ○ | OK | OK | 国家公務員法85条・79条2号正確 |
| 33 | `gyo-act-civil-servant-appeal-001` | 行政法 | × | OK | OK | 国家公務員法90条・90条の2・92条の2正確 |
| 34 | `gyo-act-civil-servant-special-post-001` | 行政法 | ○ | OK | OK | 国家公務員法2条4項・5項、地公法4条正確 |
| 35 | `gyo-aia-succession-001` | 行政法 | × | OK | OK | 行政不服審査法15条1〜3項・6項正確 |
