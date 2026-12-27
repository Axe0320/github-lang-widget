# github-lang-widget

![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat&logo=javascript&logoColor=black)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat&logo=vercel&logoColor=white)
![Scriptable](https://img.shields.io/badge/Scriptable-1E90FF?style=flat&logoColor=white)

GitHub リポジトリの言語別バイト数を集計し、iOS Scriptable ウィジェットに表示します。公開プレビューは Public リポジトリの集計です。本人用ウィジェットでは、許可した Private リポジトリを合算できます。

## 構成

- `/api/data` は Public の言語別バイト数、`/api/chart` は Public の PNG を返します。公開結果は30分間キャッシュできます。
- `/api/private-widget` はウィジェット専用キーで保護します。既定の `format=png` は合算の PNG、`format=top` は最上位言語と割合を返します。Private を含む応答には `private, no-store` を設定します。
- `lib/githubData.js` はリポジトリ一覧の全ページを巡回し、言語別バイト数を取得します。PNG は同梱の Inter フォントで描画します。ライセンスは [OFL.txt](lib/fonts/OFL.txt) を参照してください。
- Public モードでは、既存の `loader.js` で配信コードを更新する方式と、レビュー済みの `widget-body.js` を端末に貼る方式を選べます。Private モードは端末に貼る方式を使います。

## デプロイ手順 (Vercel)

Git 連携なしで Vercel CLI から直接デプロイできます（GitHub リポジトリを別途作るのは任意）。

```bash
npm install -g vercel   # 未インストールの場合
vercel login
vercel                  # このフォルダで実行。初回はプロジェクト作成の質問に答える
vercel --prod           # 本番URLを発行
```

デプロイ後、ブラウザで以下を開いて画像が表示されれば成功です。

```
https://<your-project>.vercel.app/api/chart
https://<your-project>.vercel.app/api/widget-script   ← JSのソースコードがそのまま表示されればOK
```

### Vercel の環境変数

| 変数 | 用途 |
|---|---|
| `GITHUB_TOKEN` | 任意。公開 API の GitHub レート制限に余裕を持たせるための Public アクセス用トークン。 |
| `GITHUB_PRIVATE_TOKEN` | Private モード用。対象アカウントで有効期限付きの fine-grained PAT を作成し、対象の Private リポジトリを選びます。Repository permissions は `Metadata: Read-only` のみです。 |
| `WIDGET_ACCESS_KEY` | Private モード用。GitHub PAT とは別に、パスワードマネージャーなどで生成したランダムなキーを使います。端末側にも同じキーを設定します。 |

Private 用の2つの値は Vercel の Secret として保存します。環境変数設定後は再デプロイが必要です。Preview で Private モードを試す場合は、テスト用のリポジトリに限定した PAT と専用キーを対象ブランチだけに設定してください。対象とする個人アカウントは `lib/githubData.js` の `DEFAULT_OWNER` で固定されています。Private リポジトリを追加したときは PAT の対象選択も更新してください。

### PNG API のクエリパラメータ

`/api/chart` と `/api/private-widget?format=png` で共通です。Private にはこれまでどおり `Authorization: Bearer <専用キー>` が必要です。`/api/data` と Private の `format=top` の応答は変わりません。

- `chart` は `bar`（既定）、`pie`、`donut` のいずれかです。
- 円グラフ系の `family` は `small`、`medium`（既定）、`large`、`extraLarge` です。`w` と `h` の省略時は下表の基準サイズを使います。正方形でも Small と Large は別のレイアウトなので、サイズは `family` で指定してください。
- 円グラフ系では `rowBars=1` で Large の個別割合バーを表示し、`0` または省略で非表示にします。Small と Medium は常に非表示、Extra Large は常に表示です。`legendCount` は各レイアウトの上限まで指定でき、省略時は上限、`0` はグラフのみです。`boost` は棒グラフ専用です。`rowBarHeight` は円グラフ系では行に収まる太さに制限します。
- `theme` は全形式で `dark`（既定）または `light` です。API の識別子は表記どおりに指定します。不正な値は HTTP 400 になります。画像の各辺は 1～4096 px、全体は600万画素までです。

例

```text
/api/chart?chart=pie&family=medium&theme=light
/api/chart?chart=donut&family=large&rowBars=1&w=1280&h=1280
/api/private-widget?format=png&chart=donut&family=extraLarge
```

#### 棒グラフの既定値と従来の指定

- `owner` — Public のみ対象アカウントを上書き (デフォルト: `Axe0320`)
- `w`, `h` — 出力画像サイズ (デフォルト: 600x400)
- `legendCount` — バーの下に言語名を何件テキスト表示するか (デフォルト: 6、`0`でバーのみ)
- `theme` — `dark` (デフォルト) または `light`。背景・文字色を切り替える
- `rowBars` — `1` (デフォルト) で各言語行にも my-intro 同様の個別バーを表示、`0` でテキストのみ
- `boost` — バーの太さ・凡例のフォント/ドット/行間をまとめて拡大する倍率 (デフォルト: `1`)。
  名前欄・%欄の幅（横方向）は影響を受けない（キャンバス幅を超えて崩れないようにするため）。
  `legendCount`が多くて縦に収まりきらない場合は、指定値より小さい値へ自動的に縮小される
- `rowBarHeight` — 各言語行のミニバーの太さだけをさらに拡大する倍率 (デフォルト: `1`)

## Scriptable 側のセットアップ

### Public モード

Scriptable に `scriptable/loader.js` を貼り、`SCRIPT_URL` をデプロイ先の `/api/widget-script` に設定します。デプロイした `scriptable/widget-body.js` の `API_ORIGIN` と `OWNER` も必要に応じて更新します。端末でコードを管理する場合は `widget-body.js` を直接貼り、`INCLUDE_PRIVATE = false` のまま使えます。

### Public と Private を合算する

1. 既存の Scriptable スクリプトを、レビュー済みの `scriptable/widget-body.js` 全体で置き換えます。
2. `API_ORIGIN` をデプロイ先の HTTPS オリジンに設定し、`INCLUDE_PRIVATE = true` にします。
3. Scriptable 内でスクリプトを実行し、**Set access key** から Vercel の `WIDGET_ACCESS_KEY` と同じ値を入力します。キーは端末の Keychain に保存されます。
4. ホーム画面とロック画面のウィジェットで、このスクリプトを指定します。ロック画面は既定で Public の集計を表示します。合算後の最上位言語と割合をロック画面に出す場合は `SHOW_PRIVATE_ON_LOCK_SCREEN = true` にします。

### 既存のスクリプトを更新する

先に同じ Vercel プロジェクトの API と配信スクリプトを更新します。既存の環境変数、GitHub PAT、ウィジェット専用キーはそのまま利用できます。

- **Public の loader.js** は配信先が同じなら貼り直し不要です。次回実行時に更新版を読み込みます。
- **Private または直接貼り付けた Public** は、既存のスクリプト冒頭の `API_ORIGIN`、`OWNER`、`INCLUDE_PRIVATE`、`SHOW_PRIVATE_ON_LOCK_SCREEN` を控え、そのスクリプトの中身を更新版の `widget-body.js` 全体で置き換え、控えた値を戻して保存します。Private では `INCLUDE_PRIVATE = true` を確認してください。Keychain の保存名は `API_ORIGIN` を含むので、同じ URL を維持すればキーの再登録は不要です。
- 既存のホーム画面ウィジェットはそのまま使えます。表示を変える場合だけ Parameter を編集してください。

### ホーム画面の Parameter

ウィジェットを長押しして「ウィジェットを編集」から Parameter に半角スペース区切りで入力します。英字の大文字・小文字、前後や単語間の余分な空白は無視します。

| 表示 | ダーク | ライト |
|---|---|---|
| 棒グラフ | 空欄、`dark`、`bar dark` | `light`、`bar light` |
| 円グラフ | `pie`、`pie dark` | `pie light` |
| ドーナツ | `donut`、`donut dark` | `donut light` |
| 円グラフ + 個別バー（Large） | `pie dark bars` | `pie light bars` |
| ドーナツ + 個別バー（Large） | `donut dark bars` | `donut light bars` |

`light` の別名は `white`、`白`、`ホワイト`、`ライト`、`dark` の別名は `black`、`黒`、`ブラック`、`ダーク` です。例として `donut 白 bars` も使えます。`bars` が効くのは円グラフ系の Large と Tall だけです。

### iPhone の縦長ウィジェット（Tall）

縦長の枠で `donut dark bars tall` と入力すると、上部にドーナツ、下部に最大15件のバーを表示します。言語数が増えると円を小さくして、一覧の行間を確保します。`donut dark tall` なら下部は2列で最大15件です。円グラフも同じ配置です。`bar dark tall` では上部に全体の棒グラフを置き、下に最大20件を1列で表示します。枠のサイズはホーム画面で選択してください。

`tall` はこのスクリプトの指定です。iPhone で Scriptable が `extraLarge` または未登録のサイズ名を返した場合は縦長として扱います。通常の Large と同じ名前で通知される場合は `tall` を明示してください。iPad の Extra Large は従来どおり横長です。Preview の Tall は Quick Look で表示します。

iPhone の Tall では画面の短辺の約87%をウィジェット幅の目安にし、最大400ポイント、縦横比 648:400 で端末の画面スケールを掛けて PNG を取得します。ホーム画面では画像を余白なしで枠内に収め、Quick Look には同じ PNG を渡します。実際の枠の寸法は端末や表示設定によって異なります。直接貼り付けたスクリプトでは、この調整を使うために端末側のコードも更新してください。

円グラフ系は `family=large` を使います。画像の高さが幅の1.5倍以上の Large は縦長用の配置になります。例として `/api/chart?chart=donut&family=large&w=1026&h=1662&rowBars=1` で確認できます。

### PNG とネイティブ描画の切り替え

既存の Parameter は引き続き PNG を使います。ホーム画面で `native` を追加すると、全5サイズと3形式で言語名・割合・ドーナツ中央の文字を Scriptable が描画します。外すと PNG に戻ります。ロック画面には影響しません。

| 表示 | Parameter の例 |
|---|---|
| 棒グラフ | `bar dark native` |
| 円グラフ | `pie light native` |
| ドーナツ（Large では2列） | `donut dark native` |
| ドーナツと個別バー（Large は7件） | `donut dark bars native` |
| 縦長のドーナツと個別バー（最大15件） | `donut dark bars tall native` |
| 同じ縦長枠で標準 PNG | `donut dark bars tall` |
| 同じ縦長枠で高解像度 PNG | `donut dark bars tall hd` |

`hd` は iPhone の Tall のホーム画面専用です。640×1036 に画面倍率を最大3倍まで掛けた PNG を背景に使います。3倍画像の展開には約23 MiBを要します。表示に失敗したら `hd` を外してください。`native` と両方指定した場合は `native` を優先します。

ネイティブ表示では、一覧の上限を超える言語も全体グラフとドーナツの件数に含めます。更新時に最新の集計順・色・割合を読み込みます。更新間隔は iOS とキャッシュに依存します。Large の棒グラフは件数に合わせて文字と行間を調整します。2列の一覧は左右の行を揃えます。

#### API と更新方法

- Public は `/api/chart?owner=<ユーザー名>&format=native`、Private は `/api/private-widget?format=native` を使います。JSON の `stats` 配列に全言語の `name`、`percent`、`color` を割合順に返します。Private の専用キー認証と `private, no-store` は PNG と共通です。リポジトリ名やバイト数は返しません。
- 先に API を更新します。Public の loader は次回実行時に更新されます。直接貼り付けた場合は端末側も更新してください。旧 API でネイティブ表示を指定した場合や認証に失敗した場合は `N/A` になることがあります。
- Private は自分の配信先の `/api/widget-script?variant=private` で `INCLUDE_PRIVATE = true` に設定済みのコードをテキストで確認し、既存の Scriptable スクリプトに全文を貼り付けて保存します。キーは含まれません。自動読み込みは使いません。以前と同じ `API_ORIGIN` とロック画面の公開設定を維持してください。試験用の `demo`、`swap` は不要です。

### Scriptable での Preview

1. Scriptable アプリ内でスクリプトを実行し、**Preview** を選びます。**Set access key** は Private のみ表示されます。
2. Small / Medium / Large / Extra Large / Tall (iPhone)、Bar / Pie / Donut、Dark / Light の順に選びます。
   Small、Medium、Large、対応する iPad の Extra Large では **Bar (Native)**、**Pie (Native)**、**Donut (Native)** も選択できます。Tall のネイティブ表示はホーム画面の縦長枠で確認してください。Quick Look は PNG 専用です。
3. Large と Tall の Pie / Donut に限り、**Show bars** または **Hide bars** を選びます。

選択はその回だけ有効で、ホーム画面の設定や Keychain は変わりません。途中の Cancel で取得前に終了します。通常のウィジェット実行ではメニューを表示しません。Extra Large のウィジェットプレビューは iPadOS 15 以降の対応 iPad 用です。非対応時は PNG を Quick Look で表示します。ネイティブ表示を開けない場合は案内が表示されます。

## 対応ウィジェットサイズ

`widget-body.js` は `config.widgetFamily` でレイアウトを選びます。PNG では基準画像サイズに `Device.screenScale()` を掛けた解像度で PNG を取得します。

### 円グラフ・ドーナツ

| サイズ | 基準サイズ | グラフ | 言語一覧 | 個別バー | 割合 |
|---|---|---|---|---|---|
| Small | 300×300 | 全面 | なし | なし | なし |
| Medium | 640×300 | 左 | 右に上位5件 | なし | 小数1桁 |
| Large | 640×640 | 上 | 下に2列、最大15件 | なし | 小数2桁 |
| Large + `bars` | 640×640 | 上 | 下に1列、上位7件 | あり | 小数2桁 |
| Tall | 400×648 | 上 | 下に2列、最大15件 | なし | 小数2桁 |
| Tall + `bars` | 400×648 | 上 | 下に1列、最大15件 | あり | 小数2桁 |
| Extra Large | 1024×640 | 左 | 右に最大15件 | あり | 小数2桁 |

一覧の件数にかかわらず、全言語を GitHub の言語色で12時から割合の大きい順に時計回りに描きます。小さい区画の視認性を保つため、描画時だけ最小角度を補正し、言語数が多いほど補正量と区切り線の幅を抑えます。割合の数値と個別バーには元の集計値を使います。長い言語名は省略表示します。ドーナツ中央の数字は全使用言語数です。データが空の場合は無彩色で表示し、ドーナツの件数は0になります。

### 棒グラフとロック画面

| ファミリー | 表示内容 |
|---|---|
| `small` (iPhone ホーム画面) | 棒グラフ + 上位5言語のテキスト（%は右端固定、行ごとのミニバーは無し） |
| `medium` | 棒グラフ + 上位5言語（太めのミニバー付き） |
| `large` | 棒グラフ + 上位15言語（ミニバー付き） |
| Tall（iPhone 縦長） | 棒グラフ + 上位20言語（ミニバー付き） |
| `extraLarge` (iPad ホーム画面) | 棒グラフ + 上位15言語（ミニバー付き） |
| `accessoryCircular` / `accessoryRectangular` / `accessoryInline` (ロック画面) | 最も使用率の高い言語名 + % のテキスト表示のみ |

ロック画面ウィジェットは iOS の仕様上、常にモノクロ／ティント表示に強制変換されるため、
カラーの棒グラフ画像をそのまま出しても潰れて見えるだけです。そのためロック画面向けだけは
画像ではなくテキストにフォールバックしています。

## GitHub リポジトリとして管理する場合 (任意)

このフォルダをそのまま新規 GitHub リポジトリにしたい場合:

```bash
git init
git add .
git commit -m "Initial commit"
gh repo create <repo-name> --private --source=. --push
```

Vercel 側でその GitHub リポジトリと連携すれば、`git push` するだけで自動デプロイされるようになります
（loader.js だけ手元の Scriptable に残っていれば、以後は push だけでウィジェットの中身を更新できます）。

## 検証

`npm ci` の後に `npm test` を実行します。GitHub の応答は架空データに置き換え、テスト用のキーで認証・ページネーション・3形式と全サイズの PNG 生成・ロック画面のリクエストを検証します。Scriptable のモックで Parameter、Preview の選択とキャンセル、非対応端末の代替表示に加え、ネイティブの全サイズ、表示件数、順位の変化、HD の解像度も確認します。
