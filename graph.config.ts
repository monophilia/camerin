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
// - out/renderer/assets/abstractAudioBus-BZ5XCYu3.js
// - out/renderer/assets/animationGroup.pure-CC8RankX.js
// - out/renderer/assets/audioEngineV2-DOM6wG4H.js
// - out/renderer/assets/bakedVertexAnimation-BLEPdfSU.js
// - out/renderer/assets/bakedVertexAnimation-CQpSYABJ.js
// - out/renderer/assets/basisTextureLoader-COp9eg9n.js
// - out/renderer/assets/bumpFragment-Cba4xoYC.js
// - out/renderer/assets/bumpFragment-DBU72NDk.js
// - out/renderer/assets/bumpVertex-BpFysWLh.js
// - out/renderer/assets/bumpVertex-DmU32jTG.js
// - out/renderer/assets/clearQuad.fragment-DNWlxetM.js
// - out/renderer/assets/clearQuad.vertex-DAk5UnNC.js
// - out/renderer/assets/clipPlaneFragment-BolKOj0-.js
// - out/renderer/assets/clipPlaneFragment-DkSioEF-.js
// - out/renderer/assets/clipPlaneVertex-CK3kiki5.js
// - out/renderer/assets/clipPlaneVertex-Ceux0cvu.js
// - out/renderer/assets/cubemapToSphericalPolynomial-QpbHd4dC.js
// - out/renderer/assets/dds.pure-DQaMo0Qf.js
// - out/renderer/assets/ddsTextureLoader-C3_RmGly.js
// - out/renderer/assets/dumpTools.pure-DDcGjeQl.js
// - out/renderer/assets/easing-BYJ3-v6_.js
// - out/renderer/assets/envTextureLoader-DJzBUEWv.js
// - out/renderer/assets/exrTextureLoader-DEQ2iAnD.js
// - out/renderer/assets/flowGraphAnimationHelpers-kA5VTlZ8.js
// - out/renderer/assets/flowGraphApplyForceBlock.pure-R_JTgtnv.js
// - out/renderer/assets/flowGraphApplyImpulseBlock.pure-Zj95fCg9.js
// - out/renderer/assets/flowGraphArrayIndexBlock.pure-BeXlinUD.js
// - out/renderer/assets/flowGraphBezierCurveEasingBlock.pure-DeTWc-6h.js
// - out/renderer/assets/flowGraphBinaryOperationBlock-D1tuPJHD.js
// - out/renderer/assets/flowGraphBranchBlock.pure-Q6gzKWnA.js
// - out/renderer/assets/flowGraphCachedOperationBlock-xG9WkyFq.js
// - out/renderer/assets/flowGraphCancelDelayBlock.pure-z4qD0xbf.js
// - out/renderer/assets/flowGraphCodeExecutionBlock-B9XcdT78.js
// - out/renderer/assets/flowGraphConditionalDataBlock.pure-DAoeKzeM.js
// - out/renderer/assets/flowGraphConsoleLogBlock.pure-B3AXcsWb.js
// - out/renderer/assets/flowGraphConstantBlock.pure-BiE2_Xhd.js
// - out/renderer/assets/flowGraphContextBlock.pure-CsVVC4Xc.js
// - out/renderer/assets/flowGraphCounterBlock.pure-CEAV8aOt.js
// - out/renderer/assets/flowGraphDataSwitchBlock.pure-CrFKxmSV.js
// - out/renderer/assets/flowGraphDebounceBlock.pure-CY5wZLPM.js
// - out/renderer/assets/flowGraphDebugBlock.pure-DuX5q-8C.js
// - out/renderer/assets/flowGraphDelayReferenceBlock-BoEMbXvi.js
// - out/renderer/assets/flowGraphDoNBlock.pure-DZb9SDyL.js
// - out/renderer/assets/flowGraphEasingBlock.pure-D5nK-vcL.js
// - out/renderer/assets/flowGraphEventReferenceBlock-CgbfOKzC.js
// - out/renderer/assets/flowGraphFlipFlopBlock.pure-Cdf0dWbn.js
// - out/renderer/assets/flowGraphForLoopBlock.pure-Aha0AZ8f.js
// - out/renderer/assets/flowGraphFunctionReferenceBlock.pure-DC56u2pq.js
// - out/renderer/assets/flowGraphGLTFDataProvider-BfinMPMs.js
// - out/renderer/assets/flowGraphGetAngularVelocityBlock.pure-DtE-9Cgq.js
// - out/renderer/assets/flowGraphGetAssetBlock.pure-BZV5NLQa.js
// - out/renderer/assets/flowGraphGetLinearVelocityBlock.pure-DrzNjDw_.js
// - out/renderer/assets/flowGraphGetPhysicsMassPropertiesBlock.pure-DhOz-szU.js
// - out/renderer/assets/flowGraphGetPropertyBlock.pure-B1dPue3a.js
// - out/renderer/assets/flowGraphGetSoundVolumeBlock.pure-DUI57dJF.js
// - out/renderer/assets/flowGraphGetVariableBlock.pure-BLvYswwF.js
// - out/renderer/assets/flowGraphIndexOfBlock.pure-DcuBl7Qn.js
// - out/renderer/assets/flowGraphInterpolationBlock.pure-F4vfTikj.js
// - out/renderer/assets/flowGraphIsKeyPressedBlock.pure-DRLYV1Yt.js
// - out/renderer/assets/flowGraphIsSoundPlayingBlock.pure-DKWKKoOj.js
// - out/renderer/assets/flowGraphJsonPointerParserBlock.pure-Dju3HFXi.js
// - out/renderer/assets/flowGraphKeyDownEventBlock.pure-gSibC7cs.js
// - out/renderer/assets/flowGraphKeyUpEventBlock.pure-DTYSfCU5.js
// - out/renderer/assets/flowGraphKeyboardEventBlock-CA-zocLe.js
// - out/renderer/assets/flowGraphMathBlocks.pure-B5_fr-er.js
// - out/renderer/assets/flowGraphMathCombineExtractBlocks.pure-CJWns6Jz.js
// - out/renderer/assets/flowGraphMatrixMathBlocks.pure-CDI9HSGE.js
// - out/renderer/assets/flowGraphMeshIntersectionEventBlock.pure-B0wBpp7J.js
// - out/renderer/assets/flowGraphMeshPickEventBlock.pure-BkZp38UO.js
// - out/renderer/assets/flowGraphMultiGateBlock.pure-ksz5iI2O.js
// - out/renderer/assets/flowGraphObjectReferenceBlock-BKRwMtQy.js
// - out/renderer/assets/flowGraphPauseAnimationBlock.pure-CFGoTBcM.js
// - out/renderer/assets/flowGraphPauseSoundBlock.pure-C3w7TIls.js
// - out/renderer/assets/flowGraphPhysicsCollisionEventBlock.pure-Df3S0b7a.js
// - out/renderer/assets/flowGraphPlayAnimationBlock.pure-BK6bQeKM.js
// - out/renderer/assets/flowGraphPlaySoundBlock.pure-AcRZAeSi.js
// - out/renderer/assets/flowGraphPointerDownEventBlock.pure-BQXW_UIM.js
// - out/renderer/assets/flowGraphPointerMoveEventBlock.pure-BTzKQCEB.js
// - out/renderer/assets/flowGraphPointerOutEventBlock.pure-BDqK5qdi.js
// - out/renderer/assets/flowGraphPointerOverEventBlock.pure-pCFg8PJw.js
// - out/renderer/assets/flowGraphPointerUpEventBlock.pure-YDkkgONa.js
// - out/renderer/assets/flowGraphReceiveCustomEventBlock.pure-C2gGlA24.js
// - out/renderer/assets/flowGraphSceneReadyEventBlock.pure-BOCOc3LK.js
// - out/renderer/assets/flowGraphSceneTickEventBlock.pure-D_qFj6jr.js
// - out/renderer/assets/flowGraphSendCustomEventBlock.pure-8LEl1lnk.js
// - out/renderer/assets/flowGraphSequenceBlock.pure-BS3BP0JX.js
// - out/renderer/assets/flowGraphSetAngularVelocityBlock.pure-DGrmuM6F.js
// - out/renderer/assets/flowGraphSetDelayBlock.pure-CjyjIHx7.js
// - out/renderer/assets/flowGraphSetLinearVelocityBlock.pure-C06YFtDs.js
// - out/renderer/assets/flowGraphSetPhysicsMotionTypeBlock.pure-DB-onetl.js
// - out/renderer/assets/flowGraphSetPropertyBlock.pure-DuOgeZx6.js
// - out/renderer/assets/flowGraphSetSoundVolumeBlock.pure-B9JoUETP.js
// - out/renderer/assets/flowGraphSetVariableBlock.pure-wjFqKN0Q.js
// - out/renderer/assets/flowGraphSoundAssets-DXr9IkrF.js
// - out/renderer/assets/flowGraphSoundEndedEventBlock.pure-DhzKCebl.js
// - out/renderer/assets/flowGraphStopAnimationBlock.pure-ByQe2LaX.js
// - out/renderer/assets/flowGraphStopEventPropagationBlock.pure-WzJtrGeY.js
// - out/renderer/assets/flowGraphStopSoundBlock.pure-Coo3E-jK.js
// - out/renderer/assets/flowGraphSwitchBlock.pure-o0tQQl7R.js
// - out/renderer/assets/flowGraphTernaryOperationBlock-Du5XwWv0.js
// - out/renderer/assets/flowGraphThrottleBlock.pure-Bd7Md3sK.js
// - out/renderer/assets/flowGraphTransformCoordinatesSystemBlock.pure-C6mh87Js.js
// - out/renderer/assets/flowGraphTypeToTypeBlocks.pure-DhjcIBBg.js
// - out/renderer/assets/flowGraphUnaryOperationBlock-jgKIZBXc.js
// - out/renderer/assets/flowGraphUnsupportedInteractivityBlock-u-7iiL-N.js
// - out/renderer/assets/flowGraphVectorMathBlocks.pure-1ZjL8y3Y.js
// - out/renderer/assets/flowGraphWaitAllBlock.pure-dWo0PAYJ.js
// - out/renderer/assets/flowGraphWhileLoopBlock.pure-JOxj5fR6.js
// - out/renderer/assets/fogFragment-nCOHuWD9.js
// - out/renderer/assets/gaussianSplatting-BavHlLDd.js
// - out/renderer/assets/gaussianSplatting-CaC0HZyw.js
// - out/renderer/assets/gaussianSplatting.fragment-X0FKPpLn.js
// - out/renderer/assets/gaussianSplatting.fragment-m0S9pbP2.js
// - out/renderer/assets/gaussianSplatting.vertex-DQQjaGlx.js
// - out/renderer/assets/gaussianSplatting.vertex-DTX-vEud.js
// - out/renderer/assets/gaussianSplattingVoxel.fragment-DFmFGuCt.js
// - out/renderer/assets/gaussianSplattingVoxel.fragment-bTr7XX2k.js
// - out/renderer/assets/gaussianSplattingVoxel.vertex-B0MdNJ7g.js
// - out/renderer/assets/gaussianSplattingVoxel.vertex-DO0Qs4jo.js
// - out/renderer/assets/geometry.fragment-CWrZDNuH.js
// - out/renderer/assets/geometry.fragment-Cpfb5en4.js
// - out/renderer/assets/geometry.vertex-Ccksw2jv.js
// - out/renderer/assets/geometry.vertex-E7ZgxkPg.js
// - out/renderer/assets/gsSortCount.compute-DLqx2ZAy.js
// - out/renderer/assets/gsSortKeys.compute-CLCk17Zr.js
// - out/renderer/assets/gsSortOutput.compute-ninpqwlk.js
// - out/renderer/assets/gsSortScanLocal.compute-CO99l9Km.js
// - out/renderer/assets/gsSortScanSums.compute-CaWpuwn_.js
// - out/renderer/assets/gsSortScatter.compute-DWZkpkQt.js
// - out/renderer/assets/harmonicsFunctions-CupUf3kH.js
// - out/renderer/assets/harmonicsFunctions-fY1gnDIj.js
// - out/renderer/assets/hdrTextureLoader-DbdaevJh.js
// - out/renderer/assets/helperFunctions-D-D7ee_L.js
// - out/renderer/assets/helperFunctions-DHvYNpL2.js
// - out/renderer/assets/iesTextureLoader-B8O3uyF-.js
// - out/renderer/assets/imageProcessing-CFoVQz7s.js
// - out/renderer/assets/index-Dk08x-w0.js
// - out/renderer/assets/ktxTextureLoader-ySjDV8jN.js
// - out/renderer/assets/logDepthDeclaration-CBcbw0KE.js
// - out/renderer/assets/logDepthDeclaration-D-imfWdj.js
// - out/renderer/assets/logDepthVertex-B92PeNWB.js
// - out/renderer/assets/logDepthVertex-BBIhTx6l.js
// - out/renderer/assets/mainUVVaryingDeclaration-D5M_jgNM.js
// - out/renderer/assets/mainUVVaryingDeclaration-DLwuddVh.js
// - out/renderer/assets/mesh.vertexData.functions-kpxKs9fz.js
// - out/renderer/assets/meshBlendTagFragmentOutput-C78XZED1.js
// - out/renderer/assets/meshUboDeclaration-B4QuOifo.js
// - out/renderer/assets/meshUboDeclaration-HccXKWtZ.js
// - out/renderer/assets/openpbr.fragment-DLlavIBU.js
// - out/renderer/assets/openpbr.fragment-YLPlt6I7.js
// - out/renderer/assets/openpbr.vertex-Cvic8TfK.js
// - out/renderer/assets/openpbr.vertex-DlVtCnQq.js
// - out/renderer/assets/openpbrMaterial.pure-B6T96xd0.js
// - out/renderer/assets/openpbrMaterialLoadingAdapter-CRELiXfA.js
// - out/renderer/assets/openpbrTransmissionLayerData-BTmHRlKF.js
// - out/renderer/assets/openpbrTransmissionLayerData-D3SJxmG9.js
// - out/renderer/assets/openpbrUboDeclaration-BtLzRyYy.js
// - out/renderer/assets/openpbrUboDeclaration-DS3x7CSA.js
// - out/renderer/assets/pass.fragment-DlVpLML2.js
// - out/renderer/assets/pbr.fragment-CZnEIXiL.js
// - out/renderer/assets/pbr.fragment-CkEMEGED.js
// - out/renderer/assets/pbr.vertex-CGj9_s2C.js
// - out/renderer/assets/pbr.vertex-DzVKU-7k.js
// - out/renderer/assets/pbrBRDFFunctions-Cqnygqzu.js
// - out/renderer/assets/pbrBRDFFunctions-L2E35cLQ.js
// - out/renderer/assets/pbrDebug-CmEdjeMh.js
// - out/renderer/assets/pbrDebug-DFpyS6ok.js
// - out/renderer/assets/pbrMaterial.pure-DfURLM6E.js
// - out/renderer/assets/pbrMaterialLoadingAdapter-DVvsGBCX.js
// - out/renderer/assets/pbrUboDeclaration-BxNx91IA.js
// - out/renderer/assets/pbrUboDeclaration-CNUAKEvK.js
// - out/renderer/assets/postprocess.vertex-CXjVunxV.js
// - out/renderer/assets/postprocess.vertex-oRs7BssJ.js
// - out/renderer/assets/procedural.vertex-C3Z1YUCh.js
// - out/renderer/assets/procedural.vertex-Csgaep_z.js
// - out/renderer/assets/reflectionFunction-BvQnfPbn.js
// - out/renderer/assets/reflectionFunction-Vf1MJRcw.js
// - out/renderer/assets/rgbdDecode.fragment-CmVJIuMh.js
// - out/renderer/assets/rgbdDecode.fragment-Dd4gzq41.js
// - out/renderer/assets/rgbdEncode.fragment-BijFCA0f.js
// - out/renderer/assets/rgbdEncode.fragment-DwvkLHiz.js
// - out/renderer/assets/sceneUboDeclaration-BBJHpbJm.js
// - out/renderer/assets/sceneUboDeclaration-OOJmLv44.js
// - out/renderer/assets/textureProcessor-EsJwLXeJ.js
// - out/renderer/assets/textureProcessor.fragment-B0Jp9E3q.js
// - out/renderer/assets/textureProcessor.fragment-CwEQf0Vq.js
// - out/renderer/assets/tgaTextureLoader-DuDotk3l.js
// - out/renderer/assets/vertexColorMixing-CU8_8pSH.js
// - out/renderer/assets/vertexColorMixing-DS4-cgYS.js
// - out/renderer/assets/webAudioBus-7Ok5xDWn.js
// - out/renderer/assets/webAudioEngine-BsBYHLo3.js
// - out/renderer/assets/webAudioMainBus-CO9VtRSG.js
// - playwright.config.ts
// - scripts/check-bundle.ts
// - scripts/check-layers.ts
// - scripts/make-fixture-assets.ts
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
// - src/renderer/character/click.ts
// - src/renderer/character/executor.ts
// - src/renderer/character/planner.ts
// - src/renderer/hud/item-stack.ts
// - src/renderer/hud/launcher.ts
// - src/renderer/hud/panels-local.ts
// - src/renderer/hud/panels-orca.ts
// - src/renderer/hud/rss.ts
// - src/renderer/hud/shell.ts
// - src/renderer/navigation/astar.ts
// - src/renderer/navigation/grid.ts
// - src/renderer/navigation/screen-edge.ts
// - src/renderer/scene/backend.ts
// - src/renderer/scene/character-rig.ts
// - src/renderer/scene/engine.ts
// - src/renderer/scene/glb.ts
// - src/renderer/scene/pick.ts
// - src/renderer/scene/render-governor.ts
// - src/renderer/scene/room.ts
// - src/renderer/scene/scene-boot.ts
// - src/renderer/shared/babylon/always-active.ts
// - src/renderer/shared/babylon/meshopt-decoder.ts
// - src/renderer/shared/babylon/morph-influence.ts
// - src/renderer/speech/lipsync.ts
// - src/renderer/speech/player.ts
// - src/renderer/speech/web-audio.ts
// - src/shared/app-identity.ts
// - src/shared/guards/ipc.ts
// - src/shared/guards/layout.ts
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
// - tests/helpers/fixture-server.ts
// - tests/integration/aivis-engine.test.ts
// - tests/integration/check-bundle.test.ts
// - tests/integration/check-layers.test.ts
// - tests/integration/feeds.test.ts
// - tests/integration/file-store.test.ts
// - tests/integration/logger.test.ts
// - tests/integration/mcp-server.test.ts
// - tests/integration/scene-boot.test.ts
// - tests/integration/scene-governor.test.ts
// - tests/integration/scene-room.test.ts
// - tests/integration/validate-assets.test.ts
// - tests/unit/hud/item-stack.test.ts
// - tests/unit/hud/panels-local.test.ts
// - tests/unit/hud/panels-orca.test.ts
// - tests/unit/hud/render-governor.test.ts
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
// - tests/unit/renderer/executor.test.ts
// - tests/unit/renderer/lipsync.test.ts
// - tests/unit/renderer/navigation.test.ts
// - tests/unit/renderer/planner.test.ts
// - tests/unit/renderer/player.test.ts
// - tests/unit/renderer/scene-base.test.ts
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
  // Drizzle スキーマファイルのディレクトリ
  schemaDir: "src/db/schema",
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
