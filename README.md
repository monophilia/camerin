# Camerin

macOS に常駐する Tauri v2 ベースの軽量デスクトップキャラクター・ホーム画面アプリです。保存データ・Orca 連携・MCP・音声合成は Hono の中継サーバーが受け持ち、アプリはデスクトップに同梱した中継サーバーか、宅内の常時稼働ホストで動かす中継サーバーにつなぎます。背景画像の上にデータ駆動の 2D WebGL2 キャラクターリグを描画し、無操作時の自動表示、音声読み上げ・リップシンク、時刻・Todo・予定・ニュース・天気の表示、および Orca との連携を提供します。

![Camerin ホーム画面](./docs/assets/01-home-local-1280.png)

## 主な機能

- **データ駆動 2D WebGL2 キャラクターリグとモデル切り替え**: 定義 JSON とパーツ PNG で構成されるモデルフォルダを WebGL2 で描画します。同梱モデル（`violet-gothic`）に加え、利用者が配置したモデルを設定から再起動なしで切り替えられます。
- **無操作検知による自動表示とトレイ常駐**: メニューバーに常駐し、OS の無操作状態が 5 分続くとウィンドウを自動表示し、操作を再開すると自動で隠します。メニューバーや Dock アイコンから手動で開閉することもできます。
- **Orca 常時双方向同期と MCP エンドポイント**: Orca の CLI による常時同期（既定）と、中継サーバーの MCP エンドポイント（`/mcp`）の 2 経路で連携します。接続中は item スタック・質問カード、タスク・通知・チャットパネル、Todo の Orca ホームチャット送信を利用できます。幅 768px 以上ではチャットパネルの右ペインから、768px 未満では画面下端のチャット欄から送信します。
- **2 ペインのリスト画面**: 幅 768px 以上では、チャット・ニュース・通知を左の一覧と右の詳細の 2 ペインで表示します。
- **AivisSpeech / オンデマンド Irodori-TTS 読み上げ・リップシンク**: セリフを AivisSpeech Engine または Irodori-TTS で音声合成して再生し、発話に合わせて口を動かします。最上部のボタンで読み上げの入切を切り替えられ、設定パネルから試し聞きと Irodori-TTS の導入を行えます。
- **時刻・Todo・予定・ニュース・天気**: 最上部の行に時刻・日付、Todo、読み上げ入切、天気ウィジェットを配置し、右下のメニューから予定・ニュース・設定パネルを開けます。天気の地点は 47 都道府県の選択または 7 桁の郵便番号検索で設定できます。

## アーキテクチャの特徴

- **描画ライブラリを使わない生 WebGL2**: 画面（`src/renderer/`）は描画ライブラリを使わずに生 WebGL2 で 2D キャラクターリグ（正面・横向き・覗き込み、顔表情・髪物理・リップシンク）を描画します。画面が読む外部ライブラリは、中継サーバーとの通信（`hono` のクライアント）と Tauri の口（`@tauri-apps/*`）だけです。層の依存関係と禁止 import は自動検査スクリプトで検証します。
- **同じプロトコルの中継サーバー**: デスクトップ同梱の中継サーバーと宅内のホストの中継サーバーは同じ HTTP・WebSocket・MCP のプロトコルで動き、画面はトークン付きでつなぎます。
- **0 / 30 / 60fps フレームガバナ**: ウィンドウ非表示時は描画ループを停止（0fps）、待機動作時は 30fps、活発な動作時は 60fps にフレームレートを制御します。バッテリー駆動時は解像度スケールを自動で抑えます。
- **オンデマンド TTS 子プロセス管理**: 音声合成が必要なタイミングだけ、中継サーバーが AivisSpeech Engine や Irodori-TTS worker を子プロセスとして起動し、無使用状態が続くと自動停止します。定型セリフはキャッシュを再利用します。

## 必要環境

- macOS 14 以上（Apple Silicon）
- Node.js（中継サーバーの実行、動作確認版: v24.22.1）
- pnpm（動作確認版: 12.15.0）
- Bun（中継サーバー・同梱の中継サーバーのビルドと保守用スクリプト、動作確認版: 1.4.5）
- Rust（Tauri のビルド、動作確認版: 1.99.1）
- Xcode（アイコンの生成 `pnpm icons` に Icon Composer を使う、動作確認版: 27.3）
- 任意連携: AivisSpeech または Irodori-TTS（読み上げ利用時）、Orca.app（Orca 連携利用時）

## 起動・ビルド・検証

### デスクトップアプリ（Tauri）の起動

```sh
pnpm install
pnpm build:sidecar   # 同梱する中継サーバー（src-tauri/binaries/camerin-relay-aarch64-apple-darwin）を作る
pnpm tauri dev       # 画面の開発サーバー（pnpm dev:web）を立ててアプリを起動する
```

- 起動直後のウィンドウは隠れています。メニューバーの「部屋」→「お部屋を開く」か Dock のアイコンで開きます。
- デスクトップは既定で「この Mac の中継サーバー」につなぎ、同梱の中継サーバーを `127.0.0.1:47821` で起動します。データは `~/Library/Application Support/character-room/` に置きます。
- デスクトップは MCP が無効でも 47821 番のポートを常に使います（`src/contract/types.ts` の `LOCAL_RELAY_RULE`）。ほかのプログラムが `127.0.0.1:47821` で待ち受けていると同梱の中継サーバーが起動できず、画面の上端に「中継サーバーにつながっていません。再接続しています。」の帯、設定の「接続」タブに「ローカルの中継サーバーを起動できませんでした。」が出たまま自動では起動し直さないので、ポートを空けてから「接続」タブで「この Mac の中継サーバー」を保存し直します。
- 宅内のホストの中継サーバーにつなぐ時は、設定の「接続」タブで「別の機械の中継サーバー」を選び、中継サーバーの URL（例: `http://relay.lan:47821`）とクライアントのトークン（下の「宅内のホストで中継サーバーを動かす」の手順 4）を入れて「保存して接続」を押します。
- `pnpm tauri dev`（debug のビルド）の時だけ、下の「中継サーバーの環境変数」（`CAMERIN_SIDECAR_NONCE` を除く）で同梱の中継サーバーの設定を上書きできます。リリースのアプリは、アプリの環境にこれらの変数があっても、同梱の中継サーバーへ渡しません。

### 宅内のホストで中継サーバーを動かす

```sh
pnpm install
pnpm build:relay     # dist/relay/relay.js を作る
CAMERIN_DATA_DIR="$HOME/camerin-data" \
CAMERIN_ASSET_ROOT="$PWD/assets" \
CAMERIN_HOST=0.0.0.0 \
CAMERIN_ALLOWED_HOSTS="relay.lan:47821,192.168.0.120:47821" \
CAMERIN_PUBLIC_URL="http://relay.lan:47821" \
pnpm relay
```

Bun で動かす時は、`pnpm relay` の代わりに `bun src/main/app/relay-entry.ts` を使います。

中継サーバーの環境変数:

- `CAMERIN_DATA_DIR`: 必須。保存データ・トークン・ログを置くフォルダの絶対パス
- `CAMERIN_ASSET_ROOT`: 必須。同梱のモデル・背景・音声を置いた `assets/` の絶対パス
- `CAMERIN_HOST`: 待ち受けるアドレス。既定は `127.0.0.1`。宅内の別の機械からつなぐ時は `0.0.0.0` かホストの LAN のアドレス
- `CAMERIN_PORT`: 待ち受けるポート。既定は `47821`
- `CAMERIN_ALLOWED_HOSTS`: 受け付ける `Host` ヘッダ（`名前:ポート`）をカンマ区切りで足す
- `CAMERIN_PUBLIC_URL`: 設定パネルの MCP タブに出す接続先の基点。既定は `http://<CAMERIN_HOST>:<CAMERIN_PORT>`
- `CAMERIN_ORCA_CLI`: Orca の CLI のパス。省くと、設定の Orca.app の中の CLI を使う
- `CAMERIN_WEB_ROOT`: 指定すると、そのフォルダの画面のファイルも配る
- `CAMERIN_SIDECAR_NONCE`: デスクトップのアプリが同梱の中継サーバーに渡す値。手では付けない
- `ORCA_ENVIRONMENT`・`ORCA_PAIRING_CODE`: 在れば Orca の CLI に渡す

宅内のホストの名前で設定する手順:

1. クライアント（デスクトップ・モバイル）が中継サーバーへつなぐ時の名前を決めます（例: `relay.lan`）。ルーターの DNS か各端末の hosts で、その名前をホストの LAN のアドレスに向けます。
2. `CAMERIN_ALLOWED_HOSTS` に、クライアントが使う `名前:ポート` をすべて書きます。名前とアドレスの両方でつなぐなら両方を書きます（例: `relay.lan:47821,192.168.0.120:47821`）。大文字と小文字は区別せず、前後の空白と空の値は無視します。`<CAMERIN_HOST>:<ポート>`・`127.0.0.1:<ポート>`・`localhost:<ポート>` は書かなくても受け付けます。ここに無い `Host` の要求は 403 になります。
3. MCP の接続先にも同じ名前を出す時は、`CAMERIN_PUBLIC_URL` を `http://relay.lan:47821` にします。
4. 起動すると、`CAMERIN_DATA_DIR` の中にクライアントのトークン（`client-token`）と MCP のトークン（`mcp-token`）が作られます。アプリの「接続」タブには `client-token` の値を、AI エージェントには MCP タブの接続先と `mcp-token` の値を渡します。
5. クライアントの端末で `curl http://relay.lan:47821/health` が `{"ok":true}` を返せば、名前と `CAMERIN_ALLOWED_HOSTS` の設定が通っています。

### ビルド

```sh
pnpm build                      # 画面（dist/renderer）と中継サーバー（dist/relay/relay.js）
pnpm tauri build --bundles app  # macOS のアプリ（画面と同梱の中継サーバーをビルドしてから束ねる）
```

`pnpm tauri build` は `src-tauri/target/release/bundle/macos/Camerin.app` にアプリを出力します。署名は ad-hoc で、公証はしません。

### 検証コマンド

```sh
pnpm typecheck     # TypeScript 型検査（tsc --noEmit）
pnpm test          # 単体・結合テスト（Vitest）
pnpm test:assets   # アセット受け入れ検査（モデル・背景・音声 manifest）
pnpm test:e2e      # E2E テスト（画面と中継サーバーをビルドして Playwright で実行）
```

## モデルの追加・切り替え

1. モデルフォルダ（`<id>/` 配下に `model.json`・`rig.json`・`side_rig.json`・`parts/`・`side_parts/`、任意の `room_bg.jpg`）を、中継サーバーのデータフォルダの `models/` に置きます。デスクトップで「この Mac の中継サーバー」につないでいる時は、設定パネルの「表示」タブの「フォルダを開く」でこのフォルダを開けます。
2. 「表示」タブの「再読込」を押して一覧を更新し、モデルを選択すると再起動なしで切り替わります。

モデルフォルダの仕様や検証方法（`bun scripts/validate-assets.ts`）の詳細は [モデルマニュアル](./manuals/04.mainte-model.md) を参照してください。

## 既知の限界

- 対応する macOS は 14 以上です（`src-tauri/tauri.macos.conf.json` の `minimumSystemVersion`）。
- macOS 26 の外観別のアイコン（`Assets.car`）は同梱しません。アプリのアイコンは `icon.icns` だけです。

## 詳細マニュアル

アーキテクチャ、運用・保守、各連携機能、データフローの詳細は [マニュアル索引](./manuals/00.index.md) を参照してください。
