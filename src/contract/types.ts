export type Result<T, C extends string> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: C };

export const APP_ID = "com.monophilia.character-room" as const;

export const APP_PROTOCOL = {
  scheme: "app",
  host: "room",
  rendererPrefix: "/renderer/",
  assetsPrefix: "/assets/",
  entry: "app://room/renderer/index.html",
} as const;

export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" as const;

export const PRESENCE_MODES = ["hidden", "auto", "manual"] as const;
export type PresenceMode = (typeof PRESENCE_MODES)[number];

export const BEHAVIOR_INTENTS = ["autonomous", "attentive"] as const;
export type BehaviorIntent = (typeof BEHAVIOR_INTENTS)[number];

export const PRESENCE_EVENTS = ["idle", "active", "locked", "open-manual", "close", "suspend"] as const;
export type PresenceEvent = (typeof PRESENCE_EVENTS)[number];

export const PRESENCE_EFFECTS = ["none", "show-inactive", "show-focus", "hide"] as const;
export type PresenceEffect = (typeof PRESENCE_EFFECTS)[number];

export const PRESENCE_TIMING = { idleThresholdSec: 300, pollIntervalMs: 2000 } as const;

export type PresenceState = { readonly mode: PresenceMode; readonly intent: BehaviorIntent };

export type PresenceTransition = { readonly mode: PresenceMode; readonly intent: BehaviorIntent | "keep"; readonly effect: PresenceEffect };

export const PRESENCE_TRANSITIONS: Readonly<Record<PresenceMode, Readonly<Record<PresenceEvent, PresenceTransition>>>> = {
  hidden: {
    idle: { mode: "auto", intent: "autonomous", effect: "show-inactive" },
    active: { mode: "hidden", intent: "keep", effect: "none" },
    locked: { mode: "hidden", intent: "keep", effect: "none" },
    "open-manual": { mode: "manual", intent: "attentive", effect: "show-focus" },
    close: { mode: "hidden", intent: "keep", effect: "none" },
    suspend: { mode: "hidden", intent: "keep", effect: "none" },
  },
  auto: {
    idle: { mode: "auto", intent: "keep", effect: "none" },
    active: { mode: "hidden", intent: "keep", effect: "hide" },
    locked: { mode: "hidden", intent: "keep", effect: "hide" },
    "open-manual": { mode: "manual", intent: "attentive", effect: "show-focus" },
    close: { mode: "hidden", intent: "keep", effect: "hide" },
    suspend: { mode: "hidden", intent: "keep", effect: "hide" },
  },
  manual: {
    idle: { mode: "manual", intent: "autonomous", effect: "none" },
    active: { mode: "manual", intent: "keep", effect: "none" },
    locked: { mode: "hidden", intent: "keep", effect: "hide" },
    "open-manual": { mode: "manual", intent: "attentive", effect: "show-focus" },
    close: { mode: "hidden", intent: "keep", effect: "hide" },
    suspend: { mode: "hidden", intent: "keep", effect: "hide" },
  },
} as const;

export type PresenceNotice = { readonly mode: PresenceMode; readonly intent: BehaviorIntent; readonly onBattery: boolean };

export const RENDER_BACKENDS = ["webgl2", "webgpu"] as const;
export type RenderBackend = (typeof RENDER_BACKENDS)[number];
export const DEFAULT_RENDER_BACKEND: RenderBackend = "webgl2";

export const RENDER_POLICY = { idleFps: 30, activeFps: 60, normalMaxPixelRatio: 1.5, powerSavePixelRatio: 1.0 } as const;

export const RENDER_LOADS = ["idle", "active"] as const;
export type RenderLoad = (typeof RENDER_LOADS)[number];

export const VISEMES = ["viseme_aa", "viseme_ih", "viseme_ou", "viseme_ee", "viseme_oh"] as const;
export type Viseme = (typeof VISEMES)[number];
export type VisemeWeights = Readonly<Record<Viseme, number>>;

export const EXPRESSIONS = ["neutral", "happy", "wink", "pout", "starry"] as const;
export type Expression = (typeof EXPRESSIONS)[number];

export const CHARACTER_CLIPS = {
  idle: { loop: true, minSec: 2, maxSec: 8 },
  walk: { loop: true, minSec: 0.6, maxSec: 2 },
  run: { loop: true, minSec: 0.4, maxSec: 1.5 },
  talk_idle: { loop: true, minSec: 2, maxSec: 8 },
  sit_idle: { loop: true, minSec: 2, maxSec: 8 },
  greet: { loop: false, minSec: 1, maxSec: 3 },
  peek_left: { loop: false, minSec: 3, maxSec: 6 },
  peek_right: { loop: false, minSec: 3, maxSec: 6 },
  sit_down: { loop: false, minSec: 1, maxSec: 3 },
  stand_up: { loop: false, minSec: 1, maxSec: 3 },
  sit_lean_fall: { loop: false, minSec: 2, maxSec: 5 },
  get_up: { loop: false, minSec: 2, maxSec: 6 },
} as const;
export type CharacterClip = keyof typeof CHARACTER_CLIPS;

export const ASSET_COORDINATES = {
  unit: "meter",
  upAxis: "+Y",
  gltfForwardAxis: "+Z",
  origin: "足元の中央が (0, 0, 0)。床は y = 0",
  animationSampleFps: 30,
} as const;

export const CHARACTER_ASSET = {
  rootNode: "CharacterRoot",
  heightM: { min: 1.5, max: 1.7 },
  maxTriangles: 30000,
  maxJoints: 90,
  maxMaterials: 4,
  maxTextures: 4,
  maxTextureSizePx: 2048,
  maxFileBytes: 8388608,
  requiredBones: [
    "Hips", "Spine", "Chest", "Neck", "Head",
    "LeftUpperArm", "LeftLowerArm", "LeftHand", "RightUpperArm", "RightLowerArm", "RightHand",
    "LeftUpperLeg", "LeftLowerLeg", "LeftFoot", "RightUpperLeg", "RightLowerLeg", "RightFoot",
  ],
  blinkMorph: "blink",
  expressionMorphs: { happy: "expr_happy", wink: "expr_wink", pout: "expr_pout", starry: "expr_starry" },
  rootHasNoAnimation: true,
} as const;

export const CHAIR_ASSET = {
  rootNode: "ChairRoot",
  maxTriangles: 5000,
  maxTextureSizePx: 1024,
  maxFileBytes: 2097152,
  clips: { lean_fall: "sit_lean_fall", restore: "get_up" },
  pairedClipToleranceSec: 0.034,
} as const;

export const DESK_ASSET = { rootNode: "DeskRoot", maxTriangles: 5000, maxTextureSizePx: 1024, maxFileBytes: 2097152 } as const;

export const ROOM_ASSET = { rootNode: "RoomRoot", maxTriangles: 20000, maxTextures: 2, maxTextureSizePx: 2048, maxFileBytes: 8388608 } as const;

export const ASSET_EXTENSIONS = {
  requiredOnEveryMaterial: "KHR_materials_unlit",
  allowed: ["KHR_materials_unlit", "EXT_meshopt_compression", "KHR_mesh_quantization", "KHR_texture_transform", "EXT_texture_webp"],
} as const;

export const ASSET_PATHS = {
  character: "models/character/character.glb",
  room: "models/room/room.glb",
  chair: "models/furniture/chair.glb",
  desk: "models/furniture/desk.glb",
  layout: "layout/room-layout.json",
  voiceManifest: "voice/manifest.json",
  voiceDir: "voice/",
} as const;

export const MESHOPT_DECODER_URL = "app://room/renderer/vendor/meshopt_decoder.js" as const;

export type FloorPoint = { readonly x: number; readonly z: number };
export type Pose = { readonly x: number; readonly z: number; readonly facingDeg: number };
export type FloorRect = { readonly x: number; readonly z: number; readonly width: number; readonly depth: number };

export const INTERACTION_TYPES = ["sit"] as const;
export type InteractionType = (typeof INTERACTION_TYPES)[number];

export type SitInteraction = {
  readonly id: string;
  readonly type: "sit";
  readonly approach: Pose;
  readonly characterClips: { readonly enter: CharacterClip; readonly loop: CharacterClip; readonly exit: CharacterClip; readonly accident: CharacterClip; readonly recover: CharacterClip };
  readonly nodeClips: { readonly accident: string; readonly recover: string } | null;
};
export type Interaction = SitInteraction;

export const LAYOUT_NODE_KINDS = ["room", "furniture"] as const;
export type LayoutNodeKind = (typeof LAYOUT_NODE_KINDS)[number];

export type LayoutNode = {
  readonly id: string;
  readonly kind: LayoutNodeKind;
  readonly model: string;
  readonly rootNode: string;
  readonly position: readonly [number, number, number];
  readonly rotationYDeg: number;
  readonly footprint: FloorRect | null;
  readonly interactions: readonly Interaction[];
};

export const PEEK_SIDES = ["left", "right"] as const;
export type PeekSide = (typeof PEEK_SIDES)[number];

export type RoomLayout = {
  readonly version: 1;
  readonly grid: { readonly originX: number; readonly originZ: number; readonly cols: number; readonly rows: number };
  readonly camera: { readonly position: readonly [number, number, number]; readonly target: readonly [number, number, number]; readonly verticalFovDeg: number };
  readonly frontSpot: Pose;
  readonly waypoints: readonly { readonly id: string; readonly x: number; readonly z: number }[];
  readonly peekSpots: readonly { readonly id: string; readonly side: PeekSide; readonly z: number; readonly clip: CharacterClip }[];
  readonly nodes: readonly LayoutNode[];
};

export const NAVIGATION = { cellSizeM: 0.25, maxCols: 64, maxRows: 64, characterRadiusM: 0.25, peekMarginM: 0.05, wallClearanceM: 0.4 } as const;

export const FACING_CONVENTION = "facingDeg と rotationYDeg は、正面（glTF の +Z）が向く方位。0 はカメラ側（-Z）、90 は画面右（+X）。向きのベクトルは (sin θ, 0, -cos θ)" as const;

export const PLACEMENT_RULE = "Babylon の glTF ローダーは、左手系のシーンに読み込んだ GLB のノードを __root__（回転 (0, 1, 0, 0)、拡大 (1, 1, -1)）の子にし、読み込んだノードに rotationQuaternion を持たせる。配置は、GLB ごとに rotationQuaternion を持たない親の TransformNode を原点に作り、その GLB の読み込みの結果（rootNodes）から取った __root__ を setParent でその子にしてから、親に position.set(x, y, z) と rotation.set(0, π − θ, 0) を当てる（θ は facingDeg・rotationYDeg のラジアン）。GLB の中のノード（CharacterRoot・ChairRoot など）の position と rotation は書かない。位置と向きは、ワールド座標（getAbsolutePosition）で確かめる。θ が 180 の時、glTF の +Z はワールドの +Z、glTF の +X はワールドの -X" as const;

export const SKINNED_MESH_RULE = "Babylon は、スキンメッシュを描くかどうかと当たり判定を、読み込み時の姿勢の境界と頂点で決め、骨の動きを反映しない。キャラクターのスキンメッシュ（skeleton を持つメッシュ）の全部には、読み込みの直後に alwaysSelectAsActiveMesh を true にする（setAlwaysActive を通す）。当たり判定は、スキンメッシュの全部に refreshBoundingInfo({ applySkeleton: true }) を呼んでから、キャラクターの全メッシュを対象に pick する" as const;

export const SIT_GEOMETRY = { seatBackOffsetM: 0.525, seatHeightM: 0.45, toleranceM: 0.01 } as const;

export const PEEK_GEOMETRY = { headLeanM: 0.7, leanToward: { peek_left: "+X", peek_right: "-X" } } as const;

export const DEFAULT_ROOM_LAYOUT: RoomLayout = {
  version: 1,
  grid: { originX: -4.5, originZ: -0.5, cols: 36, rows: 20 },
  camera: { position: [0, 1.2, -4.2], target: [0, 1.2, 2], verticalFovDeg: 40 },
  frontSpot: { x: 0.125, z: 0.625, facingDeg: 0 },
  waypoints: [
    { id: "w1", x: -1.625, z: 1.125 },
    { id: "w2", x: -0.625, z: 2.375 },
    { id: "w3", x: 0.875, z: 1.375 },
    { id: "w4", x: -2.125, z: 2.875 },
    { id: "w5", x: 0.125, z: 3.125 },
    { id: "w6", x: 1.125, z: 0.625 },
  ],
  peekSpots: [
    { id: "peek-left", side: "left", z: 0.375, clip: "peek_left" },
    { id: "peek-right", side: "right", z: 0.375, clip: "peek_right" },
  ],
  nodes: [
    { id: "room", kind: "room", model: "models/room/room.glb", rootNode: "RoomRoot", position: [0, 0, 0], rotationYDeg: 180, footprint: null, interactions: [] },
    { id: "desk", kind: "furniture", model: "models/furniture/desk.glb", rootNode: "DeskRoot", position: [3.3, 0, 2.65], rotationYDeg: 270, footprint: { x: 2.95, z: 1.9, width: 0.7, depth: 1.5 }, interactions: [] },
    {
      id: "chair",
      kind: "furniture",
      model: "models/furniture/chair.glb",
      rootNode: "ChairRoot",
      position: [2.1, 0, 2.625],
      rotationYDeg: 90,
      footprint: { x: 1.85, z: 2.375, width: 0.5, depth: 0.5 },
      interactions: [
        {
          id: "chair-sit",
          type: "sit",
          approach: { x: 2.625, z: 2.625, facingDeg: 90 },
          characterClips: { enter: "sit_down", loop: "sit_idle", exit: "stand_up", accident: "sit_lean_fall", recover: "get_up" },
          nodeClips: { accident: "lean_fall", recover: "restore" },
        },
      ],
    },
  ],
} as const;

export const LOCOMOTION = { walkSpeedMps: 0.9, runSpeedMps: 2.2, turnRateDegPerSec: 540, arriveRadiusM: 0.05, crossfadeSec: 0.2 } as const;

export const GAITS = ["walk", "run"] as const;
export type Gait = (typeof GAITS)[number];

export const POSTURES = ["standing", "seated", "floored"] as const;
export type Posture = (typeof POSTURES)[number];

export const CLIP_POSTURE_AFTER: Readonly<Partial<Record<CharacterClip, Posture>>> = {
  sit_down: "seated",
  stand_up: "standing",
  sit_lean_fall: "floored",
  get_up: "standing",
} as const;

export const UNINTERRUPTIBLE_CLIPS: readonly CharacterClip[] = ["greet", "peek_left", "peek_right", "sit_down", "stand_up", "sit_lean_fall", "get_up"] as const;

export const BEHAVIOR_KINDS = ["idle", "wander", "peek", "sit", "return-greet", "attend"] as const;
export type BehaviorKind = (typeof BEHAVIOR_KINDS)[number];

export const AUTONOMOUS_BEHAVIORS = ["idle", "wander", "peek", "sit"] as const;
export type AutonomousBehavior = (typeof AUTONOMOUS_BEHAVIORS)[number];

export const PLANNER = {
  weights: { idle: 2, wander: 4, peek: 1.5, sit: 2 },
  noImmediateRepeat: ["peek", "sit"],
  idleHoldMs: { min: 4000, max: 10000 },
  wanderPauseMs: { min: 2000, max: 6000 },
  seatedHoldMs: { min: 12000, max: 30000 },
  fallProbability: 0.35,
  attentiveHoldAfterSpeechMs: 5000,
  replanCooldownMs: 3000,
  replanRule: "wander・peek・sit の計画の末尾に、idle の hold（replanCooldownMs）を付ける",
} as const;

export type HoldUntil =
  | { readonly kind: "duration"; readonly ms: number }
  | { readonly kind: "speech-end"; readonly extraMs: number }
  | { readonly kind: "forever" };

export type SpeechTrigger =
  | { readonly kind: "greeting" }
  | { readonly kind: "tap" }
  | { readonly kind: "fall" }
  | { readonly kind: "panel-open"; readonly panel: PanelId }
  | { readonly kind: "news-reaction"; readonly newsId: string }
  | { readonly kind: "request-created"; readonly requestId: string }
  | { readonly kind: "request-replied"; readonly requestId: string }
  | { readonly kind: "login-claimed" }
  | { readonly kind: "notice"; readonly noticeId: string }
  | { readonly kind: "question-asked"; readonly questionId: string }
  | { readonly kind: "chat-replied"; readonly chatId: string };

export type ActionStep =
  | { readonly kind: "move"; readonly to: FloorPoint; readonly gait: Gait }
  | { readonly kind: "face"; readonly facingDeg: number }
  | { readonly kind: "clip"; readonly clip: CharacterClip; readonly nodeClip: { readonly nodeId: string; readonly clip: string } | null }
  | { readonly kind: "hold"; readonly clip: CharacterClip; readonly until: HoldUntil }
  | { readonly kind: "speak"; readonly trigger: SpeechTrigger };

export type Plan = { readonly behavior: BehaviorKind; readonly steps: readonly ActionStep[] };

export const CLICK_OUTCOMES = ["return-now", "stand-then-return", "queued", "retalk", "ignored"] as const;
export type ClickOutcome = (typeof CLICK_OUTCOMES)[number];

export const RENDER_LOAD_BY_STEP: Readonly<Record<ActionStep["kind"], RenderLoad>> = {
  move: "active",
  face: "active",
  clip: "active",
  speak: "active",
  hold: "idle",
} as const;

export const PANEL_IDS = ["schedule", "tasks", "news", "requests", "weather", "notices", "login", "settings"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const PANEL_GROUPS = ["local", "orca"] as const;
export type PanelGroup = (typeof PANEL_GROUPS)[number];

export const LAUNCHER_ITEMS: Readonly<Record<PanelId, { readonly group: PanelGroup; readonly label: string; readonly title: string }>> = {
  schedule: { group: "local", label: "予定", title: "今日の予定" },
  tasks: { group: "orca", label: "タスク", title: "タスク" },
  news: { group: "local", label: "ニュース", title: "最新ニュース" },
  requests: { group: "orca", label: "依頼・チャット", title: "依頼・チャット" },
  weather: { group: "local", label: "天気", title: "天気予報" },
  notices: { group: "orca", label: "通知", title: "通知" },
  login: { group: "local", label: "ログイン", title: "ログイン" },
  settings: { group: "local", label: "設定", title: "設定" },
} as const;

export const LAUNCHER = { slideMs: 220, staggerMs: 30, animatedProperties: ["transform", "opacity"] } as const;

export const ORCA_ONLY_UI = ["launcher:tasks", "launcher:requests", "launcher:notices", "item-stack", "question-card", "chat-view", "orca-open-button"] as const;

export const FIXED_LINES = {
  "greet-morning": { text: "おはようございます。今日の予定から確認しましょうか？", expression: "happy" },
  "greet-day": { text: "おかえりなさい！予定とニュースをまとめておきました。", expression: "happy" },
  "greet-night": { text: "おつかれさまです。今日のログや予定を見てみますか？", expression: "happy" },
  "tap-1": { text: "はい、呼びましたか？いつでも手伝えますよ。", expression: "wink" },
  "tap-2": { text: "今日もいい調子ですね！いつでも声をかけてください。", expression: "starry" },
  "tap-3": { text: "もう、ついつんつんしすぎです。メニューも見てくださいね。", expression: "pout" },
  "open-tasks": { text: "いま動いているタスクの一覧です。", expression: "happy" },
  "open-news": { text: "新着ニュースをピックアップしました。気になる項目を押してみてください。", expression: "neutral" },
  "open-requests": { text: "依頼とチャットの窓口です。送り先を選んで書いてください。", expression: "wink" },
  "open-notices": { text: "届いている通知の一覧です。", expression: "neutral" },
  "chat-replied": { text: "チャットに返事が届きました。", expression: "starry" },
  "question-asked": { text: "確認したいことがあります。下のカードを見てください。", expression: "neutral" },
  "open-login": { text: "連続ログインスタンプカードです。今日のボーナスをどうぞ！", expression: "starry" },
  "open-settings": { text: "音声や連携の設定をいつでも切り替えられます。", expression: "neutral" },
  "login-claimed": { text: "ログインありがとうございます！また明日もお待ちしていますね。", expression: "starry" },
  "weather-unavailable": { text: "天気の情報を取得できませんでした。", expression: "pout" },
  "fall-1": { text: "いたた……もたれすぎちゃいました。", expression: "pout" },
  "fall-2": { text: "わっ！……見なかったことにしてください。", expression: "wink" },
} as const;
export type FixedLineId = keyof typeof FIXED_LINES;

export const TEMPLATE_LINES = {
  "open-schedule": { template: "今日の予定は{count}件あります。チェックで完了にできます。", params: ["count"], expression: "neutral" },
  "open-weather": { template: "{city}は{condition}、気温は{tempC}度です。", params: ["city", "condition", "tempC"], expression: "happy" },
  "status-summary": { template: "未完了の予定は{scheduleOpen}件、確認待ちは{needsYou}件です。", params: ["scheduleOpen", "needsYou"], expression: "neutral" },
  "notice-done": { template: "「{title}」が完了しました。", params: ["title"], expression: "happy" },
  "notice-error": { template: "「{title}」でエラーが起きました。", params: ["title"], expression: "pout" },
  "notice-needs-you": { template: "「{title}」で確認をお願いします。", params: ["title"], expression: "neutral" },
  "notice-info": { template: "「{title}」のお知らせです。", params: ["title"], expression: "neutral" },
  "request-created": { template: "新しい依頼「{title}」を追加しました。", params: ["title"], expression: "happy" },
  "request-replied": { template: "依頼「{title}」に返事が届きました。", params: ["title"], expression: "starry" },
  "news-reaction": { template: "「{title}」というニュースです。", params: ["title"], expression: "neutral" },
} as const;
export type TemplateLineId = keyof typeof TEMPLATE_LINES;

export const GREETING_HOURS = { morningFrom: 5, dayFrom: 11, nightFrom: 18 } as const;

export const TAP_ROTATION: readonly (FixedLineId | TemplateLineId)[] = ["tap-1", "status-summary", "tap-2", "tap-3"] as const;
export const FALL_ROTATION: readonly FixedLineId[] = ["fall-1", "fall-2"] as const;

export const SPEECH_ORIGINS = ["fixed", "template", "injected"] as const;
export type SpeechOrigin = (typeof SPEECH_ORIGINS)[number];

export const VOICE_STATUSES = ["audio", "muted", "unavailable"] as const;
export type VoiceStatus = (typeof VOICE_STATUSES)[number];

export type PhonemeCue = { readonly startSec: number; readonly endSec: number; readonly viseme: Viseme | "rest" };
export type PhonemeTimeline = { readonly cues: readonly PhonemeCue[] };

export type SpeechPayload = {
  readonly utteranceId: string;
  readonly text: string;
  readonly expression: Expression;
  readonly origin: SpeechOrigin;
  readonly wav: Uint8Array | null;
  readonly timeline: PhonemeTimeline | null;
  readonly voiceStatus: VoiceStatus;
};

export const TTS_ENGINE_IDS = ["aivis"] as const;
export type TtsEngineId = (typeof TTS_ENGINE_IDS)[number];

export const TTS_FAILURES = ["tts-engine-missing", "tts-start-timeout", "tts-http-error", "tts-timeout", "tts-text-too-long"] as const;
export type TtsFailure = (typeof TTS_FAILURES)[number];

export type TtsSynthesis = { readonly wav: Uint8Array; readonly timeline: PhonemeTimeline | null };

export interface TtsEnginePort {
  readonly id: TtsEngineId;
  health(): Promise<boolean>;
  listStyleIds(): Promise<Result<readonly number[], TtsFailure>>;
  synthesize(request: { readonly text: string; readonly speakerStyleId: number }): Promise<Result<TtsSynthesis, TtsFailure>>;
}

export const TTS = {
  aivisBaseUrl: "http://127.0.0.1:10101",
  defaultEnginePath: "/Applications/AivisSpeech.app/Contents/Resources/AivisSpeech-Engine/run",
  engineArgs: ["--host", "127.0.0.1", "--port", "10101"],
  engineStartTimeoutMs: 60000,
  healthPollMs: 500,
  idleShutdownMs: 240000,
  killGraceMs: 5000,
  requestTimeoutMs: 30000,
  maxTextChars: 400,
} as const;

export const ENGINE_OWNERSHIPS = ["stopped", "starting", "owned", "external"] as const;
export type EngineOwnership = (typeof ENGINE_OWNERSHIPS)[number];

export type VoiceManifestEntry = { readonly lineId: FixedLineId; readonly textSha256: string; readonly speakerStyleId: number; readonly file: string };
export type VoiceManifest = { readonly version: 1; readonly engine: TtsEngineId; readonly entries: readonly VoiceManifestEntry[] };

export const LIPSYNC = {
  fftSize: 1024,
  smoothingTimeConstant: 0.5,
  noiseFloorRms: 0.02,
  fullOpenRms: 0.25,
  followPerSec: 24,
  lowBandHz: { from: 200, to: 900 },
  highBandHz: { from: 1800, to: 4000 },
  highRatioFrom: 0.6,
  lowRatioTo: 0.35,
} as const;

export const BAND_VISEME_MIX = {
  high: { viseme_ee: 0.6, viseme_ih: 0.4 },
  mid: { viseme_aa: 1 },
  low: { viseme_oh: 0.6, viseme_ou: 0.4 },
} as const;

export const TEXT_TIMING = { vowelSec: 0.086, restSec: 0.07, smallSec: 0.065, commaSec: 0.21, periodSec: 0.34, spaceSec: 0.08 } as const;

export interface LipSyncDriver {
  sample(elapsedSec: number): VisemeWeights;
  finished(elapsedSec: number): boolean;
}

export const BLINK = { minIntervalSec: 2.6, maxIntervalSec: 5.0, closeSec: 0.19 } as const;

export type ScheduleItem = { readonly id: string; readonly date: string; readonly time: string; readonly title: string; readonly category: string; readonly done: boolean };

export const NEWS_SOURCES = ["rss", "injected"] as const;
export type NewsSource = (typeof NEWS_SOURCES)[number];
export type NewsItem = {
  readonly id: string;
  readonly source: NewsSource;
  readonly title: string;
  readonly summary: string | null;
  readonly url: string | null;
  readonly tag: string;
  readonly publishedAt: string;
  readonly reactionText: string | null;
};

export const REQUEST_STATUSES = ["open", "claimed", "done"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_KINDS = ["デザイン", "実装", "調査", "その他"] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_PRIORITIES = ["高", "中", "低"] as const;
export type RequestPriority = (typeof REQUEST_PRIORITIES)[number];
export type RequestReply = { readonly at: string; readonly text: string };
export type RequestItem = {
  readonly id: string;
  readonly title: string;
  readonly kind: RequestKind;
  readonly priority: RequestPriority;
  readonly detail: string;
  readonly createdAt: string;
  readonly status: RequestStatus;
  readonly claimedBy: string | null;
  readonly replies: readonly RequestReply[];
};

export type LoginState = { readonly streakDays: number; readonly lastClaimDate: string | null };

export type Settings = {
  readonly voice: { readonly enabled: boolean; readonly volume: number; readonly engine: TtsEngineId; readonly enginePath: string; readonly speakerStyleId: number | null };
  readonly weather: { readonly latitude: number; readonly longitude: number; readonly cityLabel: string };
  readonly news: { readonly feedUrls: readonly string[] };
  readonly mcp: { readonly enabled: boolean; readonly port: number };
  readonly orca: { readonly appPath: string };
};

export const DEFAULT_SETTINGS: Settings = {
  voice: { enabled: true, volume: 0.8, engine: "aivis", enginePath: TTS.defaultEnginePath, speakerStyleId: null },
  weather: { latitude: 35.68, longitude: 139.76, cityLabel: "東京" },
  news: { feedUrls: [] },
  mcp: { enabled: false, port: 47821 },
  orca: { appPath: "/Applications/Orca.app" },
} as const;

export const ITEM_STATUSES = ["needs-you", "in-progress", "waiting", "planned", "done", "canceled"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];
export const OPEN_ITEM_STATUSES = ["needs-you", "in-progress", "waiting", "planned"] as const;
export const CLOSED_ITEM_STATUSES = ["done", "canceled"] as const;
export type OrcaItem = {
  readonly number: number;
  readonly title: string;
  readonly description: string;
  readonly doneMeans: string;
  readonly status: ItemStatus;
  readonly chatId: string | null;
  readonly updatedAt: string;
};

export type OrcaQuestionOption = { readonly label: string; readonly detail: string | null };
export type OrcaQuestion = {
  readonly id: string;
  readonly itemNumber: number | null;
  readonly text: string;
  readonly options: readonly OrcaQuestionOption[];
  readonly recommended: number | null;
  readonly multi: boolean;
  readonly allowFreeText: boolean;
  readonly askedAt: string;
  readonly answered: boolean;
};

export const TASK_STATES = ["running", "succeeded", "failed", "stopped"] as const;
export type TaskState = (typeof TASK_STATES)[number];
export type OrcaTask = { readonly id: string; readonly title: string; readonly state: TaskState; readonly itemNumber: number | null; readonly agent: string | null; readonly updatedAt: string };

export const NOTICE_KINDS = ["done", "error", "needs-you", "info"] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];
export const SYSTEM_NOTIFICATION_KINDS: readonly NoticeKind[] = ["needs-you", "error"] as const;
export type OrcaNotice = {
  readonly id: string;
  readonly kind: NoticeKind;
  readonly title: string;
  readonly body: string | null;
  readonly itemNumber: number | null;
  readonly createdAt: string;
  readonly read: boolean;
};

export const CHAT_STATES = ["active", "idle", "closed"] as const;
export type ChatState = (typeof CHAT_STATES)[number];
export type OrcaChat = { readonly id: string; readonly title: string; readonly state: ChatState; readonly isHome: boolean; readonly summary: string | null; readonly lastActivityAt: string };

export const CHAT_ROLES = ["user", "bot"] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];
export type ChatMessage = { readonly id: string; readonly chatId: string; readonly role: ChatRole; readonly text: string; readonly at: string };

export const OUTBOX_KINDS = ["request", "answer", "message"] as const;
export type OutboxKind = (typeof OUTBOX_KINDS)[number];
export const OUTBOX_STATES = ["queued", "pulled", "acked"] as const;
export type OutboxState = (typeof OUTBOX_STATES)[number];
export type OutboxEntry =
  | { readonly id: string; readonly kind: "request"; readonly state: OutboxState; readonly createdAt: string; readonly requestId: string; readonly chatId: string | null; readonly title: string; readonly requestKind: RequestKind; readonly priority: RequestPriority; readonly detail: string }
  | { readonly id: string; readonly kind: "answer"; readonly state: OutboxState; readonly createdAt: string; readonly questionId: string; readonly askedAt: string; readonly itemNumber: number | null; readonly selected: readonly number[]; readonly freeText: string | null }
  | { readonly id: string; readonly kind: "message"; readonly state: OutboxState; readonly createdAt: string; readonly chatId: string; readonly messageId: string; readonly text: string };

export type OrcaData = {
  readonly items: readonly OrcaItem[];
  readonly tasks: readonly OrcaTask[];
  readonly notices: readonly OrcaNotice[];
  readonly questions: readonly OrcaQuestion[];
  readonly chats: readonly OrcaChat[];
  readonly messages: readonly ChatMessage[];
  readonly outbox: readonly OutboxEntry[];
};

export const EMPTY_ORCA: OrcaData = { items: [], tasks: [], notices: [], questions: [], chats: [], messages: [], outbox: [] } as const;

export const ORCA_LINK_STATES = ["connected", "disconnected"] as const;
export type OrcaLinkState = (typeof ORCA_LINK_STATES)[number];

export const ORCA_LINK = { ttlMs: 90000, checkIntervalMs: 5000, heartbeatHintMs: 30000 } as const;

export const ORCA_LINK_RULE = "接続中は、MCP サーバーが listening で、認証を通った最後の MCP 呼び出しからの経過が ttlMs 以内である間。それ以外は未接続。認証を通った呼び出しはどのツールでも経過を 0 に戻す" as const;

export type StoreData = {
  readonly version: 1;
  readonly schedule: readonly ScheduleItem[];
  readonly news: readonly NewsItem[];
  readonly requests: readonly RequestItem[];
  readonly login: LoginState;
  readonly settings: Settings;
  readonly orca: OrcaData;
};

export const EMPTY_STORE: StoreData = {
  version: 1,
  schedule: [],
  news: [],
  requests: [],
  login: { streakDays: 0, lastClaimDate: null },
  settings: DEFAULT_SETTINGS,
  orca: EMPTY_ORCA,
} as const;

export const STORE_LIMITS = {
  schedule: 200,
  news: 50,
  items: 100,
  tasks: 100,
  notices: 100,
  questions: 50,
  questionOptions: 8,
  chats: 50,
  messagesPerChat: 50,
  outbox: 200,
  requests: 200,
  repliesPerRequest: 50,
  feedUrls: 5,
  loginStampCells: 7,
} as const;

export const STORE_FAILURES = ["store-invalid-input", "store-not-found", "store-limit-exceeded", "store-conflict", "store-io"] as const;
export type StoreFailure = (typeof STORE_FAILURES)[number];

export type RssNewsInput = { readonly title: string; readonly url: string; readonly publishedAt: string; readonly tag: string };

export type StoreMutation =
  | { readonly op: "schedule.add"; readonly date: string; readonly time: string; readonly title: string; readonly category: string }
  | { readonly op: "schedule.toggle"; readonly id: string }
  | { readonly op: "schedule.delete"; readonly id: string }
  | { readonly op: "request.create"; readonly title: string; readonly kind: RequestKind; readonly priority: RequestPriority; readonly detail: string; readonly chatId: string | null }
  | { readonly op: "question.answer"; readonly questionId: string; readonly selected: readonly number[]; readonly freeText: string | null }
  | { readonly op: "chat.send"; readonly chatId: string; readonly text: string }
  | { readonly op: "notice.read"; readonly id: string }
  | { readonly op: "notice.read-all" }
  | { readonly op: "login.claim" }
  | { readonly op: "news.ingest-rss"; readonly items: readonly RssNewsInput[] }
  | { readonly op: "settings.update"; readonly settings: Settings };

export const WMO_CONDITIONS: readonly { readonly codes: readonly number[]; readonly label: string }[] = [
  { codes: [0], label: "快晴" },
  { codes: [1], label: "晴れ" },
  { codes: [2], label: "晴れ時々くもり" },
  { codes: [3], label: "くもり" },
  { codes: [45, 48], label: "霧" },
  { codes: [51, 53, 55, 56, 57], label: "霧雨" },
  { codes: [61, 63, 65, 66, 67], label: "雨" },
  { codes: [71, 73, 75, 77], label: "雪" },
  { codes: [80, 81, 82], label: "にわか雨" },
  { codes: [85, 86], label: "にわか雪" },
  { codes: [95, 96, 99], label: "雷雨" },
] as const;
export const WMO_UNKNOWN_LABEL = "不明" as const;

export const WEATHER = {
  endpoint: "https://api.open-meteo.com/v1/forecast",
  query: "current=temperature_2m,relative_humidity_2m,weather_code&hourly=temperature_2m,weather_code,precipitation_probability&timezone=auto&forecast_days=1",
  hourlyHours: [9, 12, 15, 18, 21],
  cacheMs: 1800000,
  timeoutMs: 10000,
  maxBytes: 262144,
} as const;

export type WeatherHour = { readonly hour: number; readonly condition: string; readonly tempC: number; readonly precipPct: number };
export type WeatherView = { readonly city: string; readonly condition: string; readonly tempC: number; readonly humidityPct: number; readonly hourly: readonly WeatherHour[]; readonly fetchedAt: string };

export const NEWS_FEED = { fetchTimeoutMs: 10000, maxBytes: 1000000, cacheMs: 1800000, maxItemsPerFeed: 20 } as const;

export const FEED_FAILURES = ["feed-network", "feed-timeout", "feed-too-large", "feed-bad-response", "feed-not-configured"] as const;
export type FeedFailure = (typeof FEED_FAILURES)[number];

export type RawFeed = { readonly url: string; readonly xml: string };

export interface FeedProvider<T> {
  fetch(): Promise<Result<T, FeedFailure>>;
}

export const MCP = {
  host: "127.0.0.1",
  path: "/mcp",
  maxBodyBytes: 2097152,
  tokenBytes: 32,
  tokenFile: "mcp-token",
  tokenFileMode: 0o600,
  maxCallsPerMinute: 120,
  injectedQueueMax: 8,
  injectedTtlMs: 1800000,
  pullOutboxMax: 50,
} as const;

export const OUTBOX_RULE = "pull_outbox は queued と pulled のエントリを古い順に返し、返した queued を pulled にする。ack_outbox で acked にする。acked になるまで何度でも返す" as const;

export const MCP_TOOLS = [
  "heartbeat", "get_status", "speak", "add_news", "upsert_schedule",
  "sync_items", "upsert_item", "close_item", "sync_tasks", "upsert_task",
  "notify", "ask_question", "cancel_question", "sync_chats", "post_chat_message",
  "pull_outbox", "ack_outbox", "reply_request",
] as const;
export type McpToolName = (typeof MCP_TOOLS)[number];

export const MCP_FAILURES = ["mcp-unauthorized", "mcp-rate-limited", "mcp-queue-full", "mcp-port-in-use", "mcp-body-too-large"] as const;
export type McpFailure = (typeof MCP_FAILURES)[number];

export const MCP_SERVER_STATES = ["disabled", "listening", "port-in-use"] as const;
export type McpServerState = (typeof MCP_SERVER_STATES)[number];
export type McpInfo = { readonly state: McpServerState; readonly url: string; readonly token: string };

export const SPEAK_OUTCOMES = ["played", "queued"] as const;
export type SpeakOutcome = (typeof SPEAK_OUTCOMES)[number];

export type AppStatus = { readonly mode: PresenceMode; readonly link: OrcaLinkState; readonly openSchedule: number; readonly pendingOutbox: number; readonly openQuestions: number; readonly queuedLines: number };

export const ORCA_FAILURES = ["orca-app-missing"] as const;
export type OrcaFailure = (typeof ORCA_FAILURES)[number];

export const TRAY = { shortLabel: "部屋", unreadRule: "接続中は、未読の通知の件数と未回答の質問の件数の和を「部屋 3」の形で出す。0 件の時と未接続の時は件数を出さない" } as const;

export const IPC_INVOKE = {
  storeSnapshot: "store:snapshot",
  storeMutate: "store:mutate",
  speechRequest: "speech:request",
  weatherGet: "feed:weather",
  newsRaw: "feed:news-raw",
  mcpInfo: "mcp:info",
  mcpRegenerateToken: "mcp:regenerate-token",
  windowHide: "window:hide",
  rendererReady: "renderer:ready",
  orcaOpen: "orca:open",
} as const;

export const IPC_EVENT = { presenceChanged: "presence:changed", storeChanged: "store:changed", speechPush: "speech:push", linkChanged: "orca:link-changed" } as const;

export type RendererBoot = { readonly presence: PresenceNotice; readonly link: OrcaLinkState };

export const IPC_FAILURES = ["ipc-invalid-payload", "ipc-forbidden-sender"] as const;
export type IpcFailure = (typeof IPC_FAILURES)[number];

export interface PreloadApi {
  storeSnapshot(): Promise<StoreData>;
  storeMutate(mutation: StoreMutation): Promise<Result<StoreData, StoreFailure | IpcFailure>>;
  speechRequest(trigger: SpeechTrigger): Promise<Result<SpeechPayload, IpcFailure>>;
  weatherGet(): Promise<Result<WeatherView, FeedFailure>>;
  newsRaw(): Promise<Result<readonly RawFeed[], FeedFailure>>;
  mcpInfo(): Promise<McpInfo>;
  mcpRegenerateToken(): Promise<McpInfo>;
  windowHide(): Promise<void>;
  rendererReady(): Promise<RendererBoot>;
  orcaOpen(): Promise<Result<true, OrcaFailure>>;
  onLinkChanged(listener: (state: OrcaLinkState) => void): void;
  onPresenceChanged(listener: (notice: PresenceNotice) => void): void;
  onStoreChanged(listener: (store: StoreData) => void): void;
  onSpeechPush(listener: (payload: SpeechPayload) => void): void;
}

export const PRELOAD_GLOBAL = "characterRoom" as const;

export interface RenderEngineFactory<Engine> {
  create(canvas: HTMLCanvasElement, backend: RenderBackend): Result<Engine, "render-backend-unsupported">;
}

export const FORBIDDEN_IMPORTS = ["@babylonjs/core", "@babylonjs/inspector", "@babylonjs/havok", "@babylonjs/core/Meshes/meshBuilder", "@babylonjs/core/Meshes/Builders", "@babylonjs/core/Legacy/legacy", "recast-navigation", "@recast-navigation/core"] as const;

export const LAYOUT_FAILURES = ["layout-invalid"] as const;
export type LayoutFailure = (typeof LAYOUT_FAILURES)[number];

export const NAV_FAILURES = ["nav-no-path", "peek-unavailable"] as const;
export type NavFailure = (typeof NAV_FAILURES)[number];

export const SCENE_FAILURES = ["asset-load-failed", "render-backend-unsupported"] as const;
export type SceneFailure = (typeof SCENE_FAILURES)[number];

export const PROTOCOL_FAILURES = ["protocol-not-found"] as const;
export type ProtocolFailure = (typeof PROTOCOL_FAILURES)[number];

export const ASSET_VIOLATION_KINDS = [
  "file-missing", "file-too-large", "root-node-missing", "root-animated", "triangles-over", "joints-over", "materials-over", "textures-over", "texture-too-large",
  "height-out-of-range", "bone-missing", "clip-missing", "clip-duration-out-of-range", "morph-missing", "material-not-unlit", "extension-not-allowed", "paired-clip-mismatch", "layout-invalid",
] as const;
export type AssetViolationKind = (typeof ASSET_VIOLATION_KINDS)[number];
export type AssetViolation = { readonly file: string; readonly kind: AssetViolationKind; readonly detail: string };

export type Cell = { readonly col: number; readonly row: number };
export type Grid = { readonly originX: number; readonly originZ: number; readonly cols: number; readonly rows: number; readonly blocked: readonly boolean[] };
export const GRID_INDEX_RULE = "blocked の添字は row × cols + col。セル (col, row) の中心は (originX + (col + 0.5) × cellSizeM, originZ + (row + 0.5) × cellSizeM)" as const;

export type PlanContext = {
  readonly layout: RoomLayout;
  readonly grid: Grid;
  readonly aspect: number;
  readonly pose: Pose;
  readonly posture: Posture;
  readonly lastAutonomous: AutonomousBehavior | null;
};

export type ExecutorState = {
  readonly plan: Plan;
  readonly stepIndex: number;
  readonly stepElapsedMs: number;
  readonly stepStarted: boolean;
  readonly path: readonly FloorPoint[];
  readonly pose: Pose;
  readonly posture: Posture;
  readonly intent: BehaviorIntent;
  readonly pendingReturn: boolean;
  readonly lastAutonomous: AutonomousBehavior | null;
};

export interface ExecutorPorts {
  setPose(pose: Pose): void;
  playLoop(clip: CharacterClip): void;
  playOnce(clip: CharacterClip): void;
  clipFinished(clip: CharacterClip): boolean;
  playNodeClip(nodeId: string, clip: string): void;
  requestSpeech(trigger: SpeechTrigger): void;
  speaking(): boolean;
}

export const SPEAKING_RULE = "speaking は、requestSpeech を呼んだ時点から、そのセリフの再生が終わるか失敗するまで true" as const;

export type ExecutorEnv = { readonly ports: ExecutorPorts; readonly layout: RoomLayout; readonly grid: Grid; readonly aspect: number; readonly rng: () => number };

export interface CharacterRigPort {
  setPose(pose: Pose): void;
  playLoop(clip: CharacterClip): void;
  playOnce(clip: CharacterClip): void;
  clipFinished(clip: CharacterClip): boolean;
  setVisemes(weights: VisemeWeights): void;
  setExpression(expression: Expression): void;
  setBlink(closed: number): void;
}

export type LineContext = { readonly hour: number; readonly store: StoreData; readonly weather: WeatherView | null; readonly tapIndex: number; readonly fallIndex: number; readonly link: OrcaLinkState };

export const ORCA_LINES: readonly (FixedLineId | TemplateLineId)[] = ["status-summary"] as const;
export const ORCA_LINES_RULE = "未接続の間、tap の順番送りは、TAP_ROTATION から ORCA_LINES のセリフを除いた並びを tapIndex で回す" as const;

export const QUESTION_STATES = ["absent", "unanswered", "answered"] as const;
export type QuestionState = (typeof QUESTION_STATES)[number];
export const QUESTION_EVENTS = ["ask", "answer", "ack-answer", "cancel", "close-item"] as const;
export type QuestionEvent = (typeof QUESTION_EVENTS)[number];
export const QUESTION_TRANSITIONS: Readonly<Record<QuestionState, Readonly<Record<QuestionEvent, QuestionState | StoreFailure>>>> = {
  absent: { ask: "unanswered", answer: "store-not-found", "ack-answer": "absent", cancel: "store-not-found", "close-item": "absent" },
  unanswered: { ask: "unanswered", answer: "answered", "ack-answer": "unanswered", cancel: "absent", "close-item": "absent" },
  answered: { ask: "unanswered", answer: "store-conflict", "ack-answer": "absent", cancel: "absent", "close-item": "absent" },
} as const;

export const REQUEST_STATES = ["absent", "open", "claimed", "done"] as const;
export type RequestState = (typeof REQUEST_STATES)[number];
export const REQUEST_EVENTS = ["ack-request", "reply", "reply-done"] as const;
export type RequestEvent = (typeof REQUEST_EVENTS)[number];
export const REQUEST_TRANSITIONS: Readonly<Record<RequestState, Readonly<Record<RequestEvent, RequestState | StoreFailure>>>> = {
  absent: { "ack-request": "absent", reply: "store-not-found", "reply-done": "store-not-found" },
  open: { "ack-request": "claimed", reply: "open", "reply-done": "done" },
  claimed: { "ack-request": "claimed", reply: "claimed", "reply-done": "done" },
  done: { "ack-request": "done", reply: "done", "reply-done": "done" },
} as const;

export const OUTBOX_EVENTS = ["pull", "ack"] as const;
export type OutboxEvent = (typeof OUTBOX_EVENTS)[number];
export const OUTBOX_TRANSITIONS: Readonly<Record<OutboxState, Readonly<Record<OutboxEvent, OutboxState>>>> = {
  queued: { pull: "pulled", ack: "acked" },
  pulled: { pull: "pulled", ack: "acked" },
  acked: { pull: "acked", ack: "acked" },
} as const;

export const ORCA_LIFECYCLE_RULE = "質問・依頼・回収キューのエントリの状態は、QUESTION_TRANSITIONS・REQUEST_TRANSITIONS・OUTBOX_TRANSITIONS の表だけで決まる。absent は保存データに無い状態で、質問の unanswered と answered は answered の欄の false と true。表の値が状態なら、その状態にする（absent なら保存データから取り除く）。値が失敗コードなら、保存データを変えずにそのコードを返す。ack-answer と ack-request は、回収キューのエントリが queued か pulled から acked になった時にだけ、対象へ当てる。ack-answer の対象は、id がエントリの questionId と同じで、askedAt がエントリの askedAt と同じ質問（無ければ absent として扱う）。ack-request の対象は、id がエントリの requestId と同じ依頼。回答のエントリの askedAt は、回答した時の質問の askedAt。close-item は、その item の番号を持つ質問すべてに当てる。reply-done は done が true の reply_request、reply は done が false の reply_request" as const;
export type ResolvedLine = { readonly text: string; readonly expression: Expression; readonly origin: SpeechOrigin; readonly fixedLineId: FixedLineId | null };

export const ANNOUNCE_RULE = "MCP 起点のセリフ（speak の注入、通知、質問、チャットの返信、依頼への返信）は、在席が manual の時だけ直ちに renderer へ送る。その時に待ち行列が残っていれば、先に待ち行列を古い順に送る。それ以外は待ち行列に積み、在席が manual で接続中になった時に古い順に送る。未接続の間は送らない。同じ定型セリフは待ち行列に 1 件だけ持つ。injectedTtlMs を過ぎたものは捨てる" as const;

export const SPEECH_PLAY_RULE = "renderer は、main から届いたセリフ（speech:push）と manual になった時の挨拶を、届いた順に 1 件ずつ最後まで再生する。利用者の操作起点のセリフ（tap・fall・panel-open・news-reaction・request-created・login-claimed）は、再生中のセリフを止めて直ちに再生する。割り込んだセリフが終わったら、待たせているセリフを届いた順に続ける" as const;

type ToolIo<T extends Readonly<Record<McpToolName, object>>> = T;

export type McpToolInputs = ToolIo<{
  readonly heartbeat: Readonly<Record<string, never>>;
  readonly get_status: Readonly<Record<string, never>>;
  readonly speak: { readonly text: string; readonly expression: Expression };
  readonly add_news: { readonly title: string; readonly summary: string | null; readonly url: string | null; readonly tag: string; readonly reactionText: string | null };
  readonly upsert_schedule: { readonly id: string | null; readonly date: string; readonly time: string; readonly title: string; readonly category: string; readonly done: boolean };
  readonly sync_items: { readonly items: readonly OrcaItem[] };
  readonly upsert_item: { readonly item: OrcaItem };
  readonly close_item: { readonly number: number; readonly status: (typeof CLOSED_ITEM_STATUSES)[number] };
  readonly sync_tasks: { readonly tasks: readonly OrcaTask[] };
  readonly upsert_task: { readonly task: OrcaTask };
  readonly notify: { readonly kind: NoticeKind; readonly title: string; readonly body: string | null; readonly itemNumber: number | null; readonly speak: boolean };
  readonly ask_question: { readonly id: string; readonly itemNumber: number | null; readonly text: string; readonly options: readonly OrcaQuestionOption[]; readonly recommended: number | null; readonly multi: boolean; readonly allowFreeText: boolean };
  readonly cancel_question: { readonly id: string };
  readonly sync_chats: { readonly chats: readonly OrcaChat[] };
  readonly post_chat_message: { readonly chatId: string; readonly text: string };
  readonly pull_outbox: { readonly limit: number };
  readonly ack_outbox: { readonly ids: readonly string[] };
  readonly reply_request: { readonly requestId: string; readonly text: string; readonly done: boolean };
}>;

export type McpToolOutputs = ToolIo<{
  readonly heartbeat: { readonly pendingOutbox: number; readonly openQuestions: number; readonly heartbeatHintMs: number };
  readonly get_status: AppStatus;
  readonly speak: { readonly outcome: SpeakOutcome };
  readonly add_news: { readonly id: string };
  readonly upsert_schedule: { readonly id: string };
  readonly sync_items: { readonly count: number };
  readonly upsert_item: { readonly number: number };
  readonly close_item: { readonly number: number };
  readonly sync_tasks: { readonly count: number };
  readonly upsert_task: { readonly id: string };
  readonly notify: { readonly id: string };
  readonly ask_question: { readonly id: string };
  readonly cancel_question: { readonly id: string };
  readonly sync_chats: { readonly count: number };
  readonly post_chat_message: { readonly id: string };
  readonly pull_outbox: { readonly entries: readonly OutboxEntry[] };
  readonly ack_outbox: { readonly acked: number };
  readonly reply_request: { readonly requestId: string };
}>;

export const ORCA_COMMAND_TOOLS = [
  "add_news", "upsert_schedule", "sync_items", "upsert_item", "close_item", "sync_tasks", "upsert_task",
  "notify", "ask_question", "cancel_question", "sync_chats", "post_chat_message", "reply_request",
] as const;
export type OrcaCommandTool = (typeof ORCA_COMMAND_TOOLS)[number];
export type OrcaCommand = { readonly [K in OrcaCommandTool]: { readonly tool: K; readonly input: McpToolInputs[K] } }[OrcaCommandTool];
export type OrcaCommandOutput = McpToolOutputs[OrcaCommandTool];

export type McpToolFailure = StoreFailure | "mcp-queue-full";

export const MCP_RESULT_RULE = "ツールの成功は content に type text の 1 件で、text は McpToolOutputs の値の JSON。失敗は isError: true で、text は { code: McpToolFailure } の JSON。入力スキーマに合わない呼び出しは SDK が isError で返し、ツールの手順を実行しない" as const;

export const QUESTION_RULE = "ask_question は同じ id の質問を置き換え、未回答に戻す。options が 0 件なら allowFreeText は true。recommended は options の添字。回答は、multi が false なら選択 1 件まで、選択 0 件かつ自由入力が空は不可、allowFreeText が false なら自由入力は不可" as const;

export interface Clock {
  now(): number;
}
export interface Scheduler {
  after(ms: number, run: () => void): () => void;
}
export interface EngineHandle {
  stop(graceMs: number): Promise<void>;
}
export interface PowerSource {
  idleSeconds(): number;
  locked(): boolean;
  onBattery(): boolean;
  onSuspend(listener: () => void): void;
  onLock(listener: () => void): void;
  onPowerSourceChanged(listener: (onBattery: boolean) => void): void;
}
export interface VoiceFiles {
  manifest(): Promise<VoiceManifest>;
  readPrebuilt(file: string): Promise<Uint8Array | null>;
  readCache(key: string): Promise<Uint8Array | null>;
  writeCache(key: string, wav: Uint8Array): Promise<void>;
}
export type LogFields = Readonly<Record<string, string | number | boolean | null>>;
export interface Logger {
  info(event: string, fields: LogFields): void;
  error(event: string, fields: LogFields): void;
}

export const UI_ATTRIBUTE = "data-ui" as const;
export const UI_MARKS = {
  canvas: "room-canvas",
  clock: "clock",
  date: "date",
  bubble: "bubble",
  launcherHandle: "launcher-handle",
  launcherItemPrefix: "launcher:",
  launcherHide: "launcher-hide",
  panel: "panel",
  panelClose: "panel-close",
  badge: "badge",
} as const;

export const DEV_ENV = { assetRoot: "CHARACTER_ROOM_ASSET_ROOT", userData: "CHARACTER_ROOM_USER_DATA", rule: "app.isPackaged が false の時だけ読む" } as const;

export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export const UI_MESSAGES = { sceneFailed: "お部屋を読み込めませんでした。", weatherFailed: "天気を取得できませんでした。", newsEmpty: "ニュースはまだありません。", outboxQueued: "送信待ち", outboxPulled: "回収済み", outboxAcked: "受領済み", openOrca: "Orca を開く" } as const;

export type AudioPlayback = { readonly durationSec: number; read(): { readonly rms: number; readonly lowEnergy: number; readonly highEnergy: number }; stop(): void };
export interface AudioPort {
  start(wav: Uint8Array, volume: number): Promise<AudioPlayback | null>;
}

export interface SceneHandles {
  readonly layout: RoomLayout;
  readonly rig: CharacterRigPort;
  playNodeClip(nodeId: string, clip: string): void;
  isCharacterHit(x: number, y: number): boolean;
  aspect(): number;
  setVisible(visible: boolean): void;
  setOnBattery(onBattery: boolean): void;
  run(frame: (dtMs: number) => RenderLoad): void;
}

export type SceneBootFailure = SceneFailure | LayoutFailure;

export const FIELD_CHAR_LIMITS = {
  id: 64, ids: 64, chatId: 64, questionId: 64, requestId: 64, messageId: 64, noticeId: 64, newsId: 64,
  title: 120, label: 120,
  description: 2000, doneMeans: 2000, detail: 2000, text: 2000, freeText: 2000,
  summary: 400, body: 400, reactionText: 400,
  category: 40, tag: 40, agent: 40, claimedBy: 40, cityLabel: 40,
  date: 40, time: 40, at: 40, createdAt: 40, updatedAt: 40, askedAt: 40, publishedAt: 40, lastActivityAt: 40, lastClaimDate: 40,
  url: 2048, enginePath: 2048, appPath: 2048, feedUrls: 2048,
} as const;

export const CHAT_MESSAGE_RULE = "orca.messages は、orca.chats に在る chatId のメッセージだけを持ち、chatId ごとに STORE_LIMITS.messagesPerChat 件まで。sync_chats は、新しい chats に無い chatId のメッセージを取り除く" as const;
export const FIELD_LIMIT_RULE = "保存データ・IPC の引数・MCP の入力の文字列の欄は、欄の名前で FIELD_CHAR_LIMITS を引いた文字数まで（feedUrls と ids は 1 件ごと）。型ガード・zod のスキーマ・画面の入力欄は、この表だけを読む。例外は MCP の speak の text で、TTS.maxTextChars まで。表に無い名前の文字列の欄は、契約の列挙の値だけを取る。文字数は文字列の length（UTF-16 の符号単位）で数える。末尾を切る時は、サロゲートペアを割らない位置で、length が上限以下で最も長くなるように切る" as const;

export const LIST_OVERFLOW = {
  schedule: "reject",
  requests: "drop-oldest-done-then-reject",
  items: "reject",
  tasks: "reject",
  questions: "reject",
  chats: "reject",
  questionOptions: "reject",
  feedUrls: "reject",
  news: "drop-oldest",
  notices: "drop-oldest",
  messagesPerChat: "drop-oldest",
  repliesPerRequest: "drop-oldest",
  outbox: "drop-oldest-acked-then-reject",
} as const;

export const LIST_OVERFLOW_RULE = "上限に達したリストへの追加は、reject なら store-limit-exceeded で保存データを変えない。drop-oldest なら古いものから捨てて上限に収める。outbox は、古い acked から捨て、acked が無ければ store-limit-exceeded。requests は、古い done から捨て、done が無ければ store-limit-exceeded。同じ ID の差し替えは追加に数えない" as const;

export type IpcReply =
  | StoreData
  | McpInfo
  | RendererBoot
  | null
  | Result<StoreData, StoreFailure | IpcFailure>
  | Result<SpeechPayload, IpcFailure>
  | Result<WeatherView, FeedFailure | IpcFailure>
  | Result<readonly RawFeed[], FeedFailure | IpcFailure>
  | Result<true, OrcaFailure | IpcFailure>;
