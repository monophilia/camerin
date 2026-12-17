/**
 * ast graph-init が生成した graph.config.ts の雛形。
 * 各フィールドの意味は下記コメント参照。overlay 運用の注記:
 * (1) ファイル移動は overlay の replace で書く(G9規約)。
 * (2) overlay で追加/置換した callable は、呼び出し先のロックも自身の
 *     locks(seq付き)として宣言する(G3規約)。
 */
// Observed candidates (projectRoot scan only; review before enabling):
// source paths:
// - contracts/20261215/character-room-mvp/bun-test.d.ts
// - contracts/20261215/character-room-mvp/expectations.test.ts
// - contracts/20261215/character-room-mvp/sync.test.ts
// - contracts/20261215/character-room-mvp/types.ts
// - electron.vite.config.ts
// - out/main/main.js
// - out/preload/index.cjs
// - playwright.config.ts
// - scripts/check-bundle.ts
// - scripts/check-layers.ts
// - scripts/prebuild-voice.ts
// - scripts/validate-assets.ts
// - src/contract/types.ts
// - src/main/adapters/aivis-engine.ts
// - src/main/adapters/bounded-body.ts
// - src/main/adapters/durable-file.ts
// - src/main/adapters/engine-process.ts
// - src/main/adapters/file-store.ts
// - src/main/adapters/logger.ts
// - src/main/adapters/mcp-server.ts
// - src/main/adapters/mcp-token.ts
// - src/main/adapters/open-meteo.ts
// - src/main/adapters/orca-app.ts
// - src/main/adapters/power.ts
// - src/main/adapters/rss-fetch.ts
// - src/main/adapters/system-notification.ts
// - src/main/adapters/tray.ts
// - src/main/adapters/voice-files.ts
// - src/main/app/app-menu.ts
// - src/main/app/main.ts
// - src/main/app/permission.ts
// - src/main/app/protocol.ts
// - src/main/app/quit.ts
// - src/main/app/window.ts
// - src/main/ipc/register.ts
// - src/main/services/attention.ts
// - src/main/services/engine-lifecycle.ts
// - src/main/services/feed-cache.ts
// - src/main/services/lifecycle.ts
// - src/main/services/mcp-tools.ts
// - src/main/services/orca-link.ts
// - src/main/services/orca-sync.ts
// - src/main/services/outbox.ts
// - src/main/services/presence.ts
// - src/main/services/speech-lines.ts
// - src/main/services/speech.ts
// - src/main/services/store-lists.ts
// - src/main/services/store-reducer.ts
// - src/main/services/store-service.ts
// - src/main/services/voice.ts
// - src/preload/index.ts
// - src/renderer/app/character-body.ts
// - src/renderer/app/character-runtime.ts
// - src/renderer/app/entry.ts
// - src/renderer/app/main.ts
// - src/renderer/app/panel-state.ts
// - src/renderer/app/speech-session.ts
// - src/renderer/bridge/api.ts
// - src/renderer/character/blink.ts
// - src/renderer/hud/item-stack.ts
// - src/renderer/hud/launcher.ts
// - src/renderer/hud/panels-local.ts
// - src/renderer/hud/panels-orca.ts
// - src/renderer/hud/rss.ts
// - src/renderer/hud/shell.ts
// - src/renderer/speech/lipsync.ts
// - src/renderer/speech/player.ts
// - src/renderer/speech/web-audio.ts
// - src/shared/app-identity.ts
// - src/shared/guards/ipc.ts
// - src/shared/guards/primitives.ts
// - src/shared/guards/store.ts
// - src/shared/https-url.ts
// - src/shared/lines.ts
// - src/shared/rng.ts
// - src/shared/settings-bounds.ts
// - tests/acceptance/assets.test.ts
// - tests/e2e/helpers/bot.ts
// - tests/e2e/helpers/room.ts
// - tests/e2e/idle-flow.spec.ts
// - tests/e2e/manual-flow.spec.ts
// - tests/e2e/orca-flow.spec.ts
// - tests/helpers/file-sync.ts
// - tests/integration/aivis-engine.test.ts
// - tests/integration/check-bundle.test.ts
// - tests/integration/check-layers.test.ts
// - tests/integration/feeds.test.ts
// - tests/integration/file-store.test.ts
// - tests/integration/logger.test.ts
// - tests/integration/mcp-server.test.ts
// - tests/integration/validate-assets.test.ts
// - tests/unit/hud/item-stack.test.ts
// - tests/unit/hud/panels-local.test.ts
// - tests/unit/hud/panels-orca.test.ts
// - tests/unit/hud/renderer-boot.test.ts
// - tests/unit/hud/shell.test.ts
// - tests/unit/main/app-menu.test.ts
// - tests/unit/main/engine-lifecycle.test.ts
// - tests/unit/main/ipc.test.ts
// - tests/unit/main/link.test.ts
// - tests/unit/main/mcp-tools.test.ts
// - tests/unit/main/orca-app.test.ts
// - tests/unit/main/orca-sync.test.ts
// - tests/unit/main/permission.test.ts
// - tests/unit/main/presence.test.ts
// - tests/unit/main/protocol.test.ts
// - tests/unit/main/quit.test.ts
// - tests/unit/main/speech-lines.test.ts
// - tests/unit/main/speech-service.test.ts
// - tests/unit/main/store-reducer.test.ts
// - tests/unit/main/store-service.test.ts
// - tests/unit/main/voice.test.ts
// - tests/unit/renderer/lipsync.test.ts
// - tests/unit/renderer/player.test.ts
// - tests/unit/shared/contract-sync.test.ts
// - tests/unit/shared/guards.test.ts
// - tests/unit/shared/lines.test.ts
// - vitest.config.ts
// schema paths: (none observed)
// migration SQL paths: (none observed)
// adapter candidates: (none observed)
// feature names: (none observed)
// SQL dialect: none
// The observations above are comments only; graph-init does not infer policy, locks,
// capabilities, suppressions, or G7 rule instances.
import { GRAPH_TYPES_SCHEMA_VERSION, defineGraphConfig } from "./graph-types";

export default defineGraphConfig({
  // 走査対象ファイルの glob(プロジェクトルート相対)
  include: ["src/**/*.ts"],
  exclude: ["**/*.test.ts", "**/*.test.tsx", "**/*.spec.ts", "**/*.spec.tsx", "**/__tests__/**", "**/__mocks__/**"],
  // 対応アダプタ(AdapterName の 9 種から選択。重複値は exit 2。依存に在る hono/express/fastify/nestjs/honox/next/react/@react-router/dev だけを書く)
  adapters: [],
  languageConfig: { typescript: { tsconfigPaths: ["tsconfig.json"] } },
  // adapter 固有の設定は adapterConfig 配下の namespace に書く。
  // honox/nextjs/script/react を adapters に含める場合は対応 namespace が必須(未設定は exit 2)。
  // 例: adapterConfig: { honox: { routesGlobs: ["app/routes/**/*.tsx"] } },
  // React 例: adapterConfig: { react: { componentGlobs: ["src/**/*.{ts,tsx}"], entryComponents: [], clientDirectives: ["use client"], componentWrappers: ["react#memo"], createElementFactories: [] } },
  //
  // adapterConfig.react.routing の実例(コメントアウト。デフォルトでは無効。有効化すると
  // 画面(screen)ノードと presents/navigates エッジの抽出が始まる)。以下いずれかを
  // adapterConfig.react.routing へ設定する:
  //
  // React Router v6/v7:
  // routing: {
  //   screenElements: [
  //     { element: "react-router#Route", selectorAttr: "path", selectorKind: "path",
  //       componentAttrs: ["element", "Component"], indexAttr: "index",
  //       caseSensitiveAttr: "caseSensitive", defaultCaseSensitive: false },
  //   ],
  //   navigatorScreens: [],
  //   staticNavigatorScreens: [],
  //   routeObjects: [
  //     { factory: "react-router#createBrowserRouter", selectorProp: "path", selectorKind: "path",
  //       componentProps: ["element", "Component"], childrenProp: "children", indexProp: "index",
  //       caseSensitiveProp: "caseSensitive", defaultCaseSensitive: false },
  //   ],
  //   navigateHooks: [
  //     { hook: "react-router#useNavigate", methods: [], selectorKind: "path" },
  //   ],
  //   linkElements: [
  //     { element: "react-router#Link", selectorAttr: "to", selectorKind: "path" },
  //     { element: "react-router#NavLink", selectorAttr: "to", selectorKind: "path" },
  //   ],
  // },
  //
  // React Navigation(native stack の例):
  // routing: {
  //   screenElements: [],
  //   navigatorScreens: [
  //     { factory: "@react-navigation/native-stack#createNativeStackNavigator", memberName: "Screen",
  //       selectorAttr: "name", selectorKind: "name", componentAttrs: ["component", "getComponent"] },
  //   ],
  //   staticNavigatorScreens: [
  //     { factory: "@react-navigation/native-stack#createNativeStackNavigator",
  //       screensProp: "screens", componentProp: "screen", selectorKind: "name" },
  //   ],
  //   routeObjects: [],
  //   navigateHooks: [
  //     { hook: "@react-navigation/native#useNavigation", methods: ["navigate", "push", "replace"],
  //       selectorKind: "name" },
  //   ],
  //   linkElements: [],
  // },
  //
  // Next.js App Router(nextjs.pageExtraction と併用する):
  // routing: {
  //   screenElements: [],
  //   navigatorScreens: [],
  //   staticNavigatorScreens: [],
  //   routeObjects: [],
  //   navigateHooks: [
  //     { hook: "next/navigation#useRouter", methods: ["push", "replace"], selectorKind: "path" },
  //   ],
  //   linkElements: [
  //     { element: "next/link#default", selectorAttr: "href", selectorKind: "path" },
  //   ],
  // },
  // SQL/DB topology is opt-in; set sqlDialect explicitly before adding migrations.
  sqlDialect: "none",
  // feature 名抽出パターンと feature 間依存の許可リスト
  feature: {
    pattern: "^src/features/(?<name>[^/]+)/",
    allowedDependencies: [],
  },
  // 全 planned route に要求する capability の既定値
  capabilityDefaults: {
    requiredCapabilities: ["guards", "wires", "error_contract"],
    bodyValidatorMethods: ["POST", "PUT", "PATCH"],
    pathParamsRequireValidator: true,
    middlewarePartialOrder: [],
    authnMiddleware: [],
    authzMiddleware: [],
  },
  // G1b が検査する実行 DB ロール名
  grantCheckRole: "app_user",
  // 解決済みシンボル→callable kind の分類規則
  kindClassification: [],
  // islands(client hydration)対象パス
  islandsPaths: [],
  // Drizzle スキーマファイルのディレクトリ(graph-types と ast の loader が欄を必須とするため、空文字で持つ)
  schemaDir: "",
  // migration SQL の走査対象
  migrationSql: [],
  // 意味エッジへ変換しない外部呼び出し先(module + 理由)
  externalTerminals: [],
  // ロック順序 rank の唯一の正本({schema}.{物理名} → 数値)
  lockRank: {},
  // HTTP の登録の位置ごとの、解析で決まらない事実の宣言
  httpRegistrationHints: [],
  // 抽出対象言語(graph-initのmarker検出または明示flagで確定。拡張子からの推定は行わない)
  language: "typescript",
});

/** loader の CLI サポート版突合に使う版数の再 export(観測経路)。 */
export const graphTypesSchemaVersion = GRAPH_TYPES_SCHEMA_VERSION;
