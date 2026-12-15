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
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" as const;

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


export const RENDER_POLICY = { idleFps: 30, activeFps: 60, normalMaxPixelRatio: 1.5, powerSavePixelRatio: 1.0 } as const;

export const RENDER_LOADS = ["idle", "active"] as const;
export type RenderLoad = (typeof RENDER_LOADS)[number];

export const VISEMES = ["viseme_aa", "viseme_ih", "viseme_ou", "viseme_ee", "viseme_oh"] as const;
export type Viseme = (typeof VISEMES)[number];
export type VisemeWeights = Readonly<Record<Viseme, number>>;

export const EXPRESSIONS = ["neutral", "happy", "wink", "pout", "starry"] as const;
export type Expression = (typeof EXPRESSIONS)[number];

export const ASSET_PATHS = {
  rig: "rig/rig.json",
  sideRig: "rig/side_rig.json",
  roomBackground: "rig/room_bg.jpg",
  partsDir: "rig/parts/",
  sidePartsDir: "rig/side_parts/",
  voiceManifest: "voice/manifest.json",
  voiceDir: "voice/",
} as const;

export const ASSET_FILE_RULE = "正面リグのパーツの画像は partsDir + パーツの id + .png。横向きリグの画像は sidePartsDir + textureId + .png。rig.json の src の欄は読まない。部屋の背景は roomBackground の 1 枚で、ポインタの位置で拡大も移動もしない" as const;

export type PartBounds = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

export const RIG_PART_GROUPS = ["hair", "head", "face", "accessory", "body"] as const;
export type RigPartGroup = (typeof RIG_PART_GROUPS)[number];

export type RigPartSpec = {
  readonly id: string;
  readonly group: RigPartGroup;
  readonly zIndex: number;
  readonly pivot: readonly [number, number];
  readonly meshCols: number;
  readonly meshRows: number;
  readonly bounds: PartBounds;
  readonly visible: boolean;
  readonly opacity: number;
  readonly clipBy?: string;
  readonly physicsScale?: number;
};

export type RigManifest = {
  readonly schema: 2;
  readonly headPivot: readonly [number, number];
  readonly neckPivot: readonly [number, number];
  readonly eyeLCenter: readonly [number, number];
  readonly eyeRCenter: readonly [number, number];
  readonly mouthCenter: readonly [number, number];
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly parts: readonly RigPartSpec[];
};

export const SIDE_PART_ROLES = [
  "arm_far", "arm_near", "thigh_far", "thigh_near", "shin_far", "shin_near", "skirt", "torso", "head_face",
  "eye_open", "eye_closed", "mouth_open", "hair_back", "hair_side", "hair_bangs", "hip_chain", "garter",
] as const;
export type SidePartRole = (typeof SIDE_PART_ROLES)[number];

export type SidePartSpec = {
  readonly id: string;
  readonly textureId: string;
  readonly role: SidePartRole;
  readonly zIndex: number;
  readonly bounds: PartBounds;
  readonly pivot: readonly [number, number];
  readonly meshCols: number;
  readonly meshRows: number;
  readonly shade: number;
  readonly leftOnly?: boolean;
};

export type SideRigManifest = {
  readonly schema: 1;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly floorY: number;
  readonly bodyHeight: number;
  readonly hipsPivot: readonly [number, number];
  readonly kneePivot: readonly [number, number];
  readonly shoulderPivot: readonly [number, number];
  readonly neckPivot: readonly [number, number];
  readonly headPivot: readonly [number, number];
  readonly parts: readonly SidePartSpec[];
};

export const FRONT_PART_IDS = [
  "back_hair", "body_inner", "neck_shadow", "skirt_pleated", "arm_R", "arm_L", "jacket_torso", "ribbon_chest", "hip_pouch_ribbon_L",
  "ear_R", "ear_L", "face_base", "nose",
  "eye_R_sclera", "eye_R_iris", "eye_R_highlight_sub", "eye_R_highlight_main", "eye_R_starry", "eye_R_lashes_lower", "eye_R_lashes_upper", "eye_R_crease", "eye_R_closed",
  "eye_L_sclera", "eye_L_iris", "eye_L_highlight_sub", "eye_L_highlight_main", "eye_L_starry", "eye_L_lashes_lower", "eye_L_lashes_upper", "eye_L_crease", "eye_L_closed",
  "mouth_cavity", "mouth_tongue", "mouth_teeth", "mouth_lip_open", "mouth_pout", "mouth_closed", "brow_R", "brow_L",
  "hair_crown_cap", "hair_side_outer_R", "hair_side_outer_L", "hair_side_inner_R", "hair_side_inner_L", "hair_bangs_R", "hair_bangs_L", "hair_bangs_C",
] as const;

export const PEEK_HAND_PARTS: readonly RigPartSpec[] = [
  { id: "peek_hand_R", group: "accessory", zIndex: 46, pivot: [440, 331], meshCols: 6, meshRows: 6, bounds: { x: 398, y: 304, w: 84, h: 42 }, visible: true, opacity: 1 },
  { id: "peek_hand_L", group: "accessory", zIndex: 47, pivot: [712, 331], meshCols: 6, meshRows: 6, bounds: { x: 670, y: 304, w: 84, h: 42 }, visible: true, opacity: 1 },
] as const;

export const SIDE_PART_IDS = [
  "side_arm_far", "side_shin_far", "side_thigh_far", "side_shin_near", "side_thigh_near", "side_garter", "side_skirt", "side_hip_chain", "side_head_face",
  "side_eye_open", "side_eye_closed", "side_mouth_open", "side_torso", "side_arm_near", "side_hair_back", "side_hair_side", "side_hair_bangs",
] as const;

export const SIDE_TEXTURE_IDS = [
  "side_arm", "side_shin_boot", "side_thigh", "side_garter", "side_skirt", "side_hip_chain", "side_head_face",
  "side_eye_open", "side_eye_closed", "side_mouth_open", "side_torso", "side_hair_back", "side_hair_side", "side_hair_bangs",
] as const;

export const SIDE_LEFT_ONLY_PART_IDS = ["side_garter", "side_hip_chain"] as const;

export const RIG_PART_SETS = {
  head: ["back_hair", "ear_R", "ear_L", "face_base", "hair_crown_cap", "nose", "brow_R", "brow_L", "hair_side_outer_R", "hair_side_outer_L", "hair_side_inner_R", "hair_side_inner_L", "hair_bangs_R", "hair_bangs_L", "hair_bangs_C"],
  frontHair: ["back_hair", "hair_crown_cap", "hair_side_outer_R", "hair_side_outer_L", "hair_side_inner_R", "hair_side_inner_L", "hair_bangs_R", "hair_bangs_L", "hair_bangs_C"],
  eyeR: ["eye_R_sclera", "eye_R_iris", "eye_R_highlight_sub", "eye_R_highlight_main", "eye_R_starry", "eye_R_lashes_lower", "eye_R_lashes_upper", "eye_R_crease", "eye_R_closed"],
  eyeL: ["eye_L_sclera", "eye_L_iris", "eye_L_highlight_sub", "eye_L_highlight_main", "eye_L_starry", "eye_L_lashes_lower", "eye_L_lashes_upper", "eye_L_crease", "eye_L_closed"],
  iris: ["eye_R_iris", "eye_L_iris", "eye_R_highlight_sub", "eye_L_highlight_sub", "eye_R_highlight_main", "eye_L_highlight_main", "eye_R_starry", "eye_L_starry"],
  mouth: ["mouth_cavity", "mouth_tongue", "mouth_teeth", "mouth_lip_open", "mouth_pout", "mouth_closed"],
} as const;

export const RIG_ASSET = {
  frontSchema: 2,
  sideSchema: 1,
  pngColorType: 6,
  maxTextureSizePx: 2048,
  maxPartFileBytes: 1048576,
  maxMeshCells: 64,
  background: { maxBytes: 2097152, maxWidthPx: 3840, maxHeightPx: 2160 },
} as const;

export const RIG_DRAW_RULE = "正面リグは、rig.json の parts に PEEK_HAND_PARTS を足し、zIndex の小さい順に描く。zIndex が同じパーツは rig.json に書かれた順で描く。clipBy を持つパーツは、clipBy のパーツのアルファが 0.08 以上の画素だけに描く。覗き込みの間は RIG_PART_SETS の head・eyeR・eyeL・mouth と PEEK_HAND_PARTS だけを描き、PEEK_HAND_PARTS を除くパーツはリグ座標の y が RIG_LAYOUT.peek.clipY を超える画素を描かない。覗き込み以外では PEEK_HAND_PARTS を描かない。横向きリグは side_rig.json の parts を zIndex の小さい順に描き、leftOnly のパーツは左向きの時だけ描く。左向きは x を反転して描く" as const;

export const FRAMING_PREFERENCES = ["auto", "waist", "chest"] as const;
export type FramingPreference = (typeof FRAMING_PREFERENCES)[number];
export const FRAMINGS = ["waist", "chest"] as const;
export type Framing = (typeof FRAMINGS)[number];

export const RIG_LAYOUT = {
  narrowBelowPx: 768,
  front: {
    waist: { bottomY: 755, heightRatio: 0.78, refHeight: 655, widthRatio: 0.72, refWidth: 580 },
    chest: { bottomY: 568, heightRatio: 0.72, refHeight: 465, widthRatio: 0.92, refWidth: 300 },
    minScale: 0.05,
  },
  side: { heightRatio: { waist: 0.66, chest: 0.54 }, minScale: 0.25, maxScale: 0.96, floorMarginPx: 22, minFloorInsetPx: 18 },
  peek: {
    clipY: 331,
    headRefSpan: 290,
    bottom: { widthRatio: 0.34, minPx: 185, maxPx: 290 },
    side: { heightRatio: 0.31, minPx: 170, maxPx: 265, anchorYRatio: 0.54 },
    edgeOverlapPx: 2,
  },
  hit: {
    front: { minX: 390, maxX: 762, minY: 106, maxY: { waist: 755, chest: 565 } },
    peek: { minX: 400, maxX: 752, minY: 106, maxY: 350 },
    sideHalfWidthRatio: 0.32,
    padXPx: 24,
    padYPx: 20,
  },
} as const;

export const FRAMING_RULE = "画角は、設定の display.framing が waist か chest ならその値。auto なら、描画先の CSS の幅が RIG_LAYOUT.narrowBelowPx 未満で chest、以上で waist。正面リグの拡大率は min(高さ × heightRatio ÷ refHeight, 幅 × widthRatio ÷ refWidth) に姿勢の scaleMul を掛けた値で、リグ座標の (canvasWidth ÷ 2, bottomY) を画面の (幅 × anchorXRatio, 高さ + offsetYPx) に合わせる。横向きリグの拡大率は、高さ × side.heightRatio ÷ bodyHeight を minScale と maxScale の間に収めて scaleMul を掛けた値で、リグ座標の (canvasWidth ÷ 2, floorY) を画面の (幅 × anchorXRatio, 高さ − 床の余白 + offsetYPx) に合わせる。床の余白は、下端の空き（setBottomInset の値）が 0 なら floorMarginPx、正なら max(minFloorInsetPx, 下端の空き)" as const;

export const BEHAVIOR_STATES = ["front", "roam_walk", "peek_left", "peek_right", "peek_bottom", "offscreen", "return_run"] as const;
export type BehaviorState = (typeof BEHAVIOR_STATES)[number];

export const RIG_VIEWS = ["front", "side_right", "side_left"] as const;
export type RigView = (typeof RIG_VIEWS)[number];

export const PEEK_EDGES = ["none", "left", "right", "bottom"] as const;
export type PeekEdge = (typeof PEEK_EDGES)[number];

export type RigPose = {
  readonly state: BehaviorState;
  readonly view: RigView;
  readonly visible: boolean;
  readonly anchorXRatio: number;
  readonly offsetYPx: number;
  readonly scaleMul: number;
  readonly walkPhase: number;
  readonly walkAmp: number;
  readonly bodyLeanDeg: number;
  readonly headYawBias: number;
  readonly velX: number;
  readonly peekEdge: PeekEdge;
  readonly peekSlidePx: number;
  readonly peekTiltRad: number;
  readonly handsAlpha: number;
  readonly tapBounce: number;
};

export const BEHAVIOR = {
  maxStepSec: 0.05,
  frontAnchorX: 0.5,
  autoFirstDelaySec: 5.5,
  frontHoldSec: 8.5,
  roam: { firstTargets: { fromLeft: 0.74, fromRight: 0.26 }, nextTargets: { fromLeft: 0.76, fromRight: 0.24 }, speedPerSec: 0.14, pauseSec: 2.2, durationSec: 10.5, scaleMul: 0.94 },
  offscreen: { leftEdgeX: -0.34, rightEdgeX: 1.34, speedPerSec: 0.24, durationSec: 5.2 },
  peek: { slideInSec: 0.38, slideFromPx: 240, durationSec: 6.5 },
  returnRun: { speedPerSec: 0.62, minSec: 0.85, arriveWithin: 0.03 },
  tapHop: { durationSec: 0.38, liftPx: 14 },
  offscreenEvery: 3,
} as const;

export const BEHAVIOR_RULE = "行動の状態は BEHAVIOR_STATES の 1 つで、初めは front。自律（intent が autonomous）の間だけ、時間で次へ進む: front は autoFirstDelaySec（自律になった直後）か frontHoldSec（それ以降）で roam_walk へ。roam_walk は roam.durationSec で、進んだ回数が offscreenEvery の倍数なら offscreen へ、それ以外は peek_bottom へ。offscreen は左右を交互に選んで画面の外まで歩き、offscreen.durationSec で、進んだ回数が offscreenEvery の倍数なら peek_bottom へ、それ以外は出ていった側の peek_left か peek_right へ。peek_* は peek.durationSec で roam_walk へ。進んだ回数は roam_walk と offscreen を抜けるたびに 1 増える。return_run は正面（frontAnchorX）へ走り、着いたら front になる。intent が attentive になった時、front と return_run 以外の状態なら return_run にする（offscreen からも戻る）。attentive の間は front から動かない。view は、front と peek_* で front、roam_walk・offscreen・return_run で進む向きの side_right か side_left。visible は、offscreen で画面の外に着いた後だけ false" as const;

export const CLICK_OUTCOMES = ["tap", "return", "ignored"] as const;
export type ClickOutcome = (typeof CLICK_OUTCOMES)[number];

export const CLICK_RULE = "描画先のクリックは、在席が manual の時だけ受ける。front で、クリックがキャラクターの当たり判定の中なら tap（タップの跳ねを始め、tap のセリフを要求する）。front で当たり判定の外なら ignored。peek_left・peek_right・peek_bottom・roam_walk なら、クリックの位置によらず return（return_run にする）。offscreen と return_run なら ignored。return で始めた return_run が front に着いた時に、tap のセリフを要求する。intent の変化で始めた return_run が着いた時はセリフを要求しない" as const;

export const RENDER_LOAD_RULE = "描画の負荷は、行動が front で、タップの跳ねが終わっていて、発話中でない時だけ idle。それ以外は active" as const;

export const HAIR_PHYSICS = {
  springs: {
    cloth: { k: 30, damp: 6.8 },
    ribbon: { k: 50, damp: 9.5 },
    bangsC: { k: 56, damp: 10.5 },
    bangsSide: { k: 48, damp: 9.4 },
    sideInner: { k: 40, damp: 8.4 },
    sideOuter: { k: 34, damp: 7.6 },
    backMid: { k: 34, damp: 7.4 },
    backTip: { k: 28, damp: 6.8 },
    sideHair: { k: 44, damp: 8.2 },
    sideSkirt: { k: 34, damp: 7.2 },
  },
  dampingRatio: { min: 0.61, max: 0.72 },
  sideHairGuard: { inwardGain: 0.08, maxInward: 0.06, maxOutward: { inner: 1.35, outer: 1.45 } },
  outerDepth: { root: 0.2, tip: 0.54 },
  rest: { epsilon: 0.005, withinSec: 3 },
} as const;

export const HAIR_RULE = "髪・服・リボンのバネ（HAIR_PHYSICS.springs）の目標値は、頭の角速度（yaw・roll・pitch）、キャラクターの横の速度、歩行の位相と振幅、タップの跳ね、頭の傾き（roll）による重力だけから作る。経過時間だけで決まる項（風のサイン波）を目標値に入れない。backTip の目標値は backMid の変位から作る。横向きリグの sideHair と sideSkirt の目標値は歩行の振幅に比例し、振幅が 0 なら 0。入力がすべて 0 になってから rest.withinSec 以内に、どのバネも変位と速度の絶対値が rest.epsilon 未満になる。バネの減衰比 damp ÷ (2 × √k) は dampingRatio の範囲。左右の横髪（hair_side_inner_R/L・hair_side_outer_R/L）の駆動は、顔の外へ向かう側は maxOutward まで通し、顔の内へ向かう側は inwardGain を掛けて maxInward までに抑える。外へ向かう側は R が x の負、L が x の正。hair_side_outer_R/L の頭の向きへの追従の深さは、根元 outerDepth.root から毛先 outerDepth.tip へ直線で変える" as const;

export type MouthShape = { readonly openY: number; readonly form: number; readonly pout: number };

export const VISEME_MOUTH_POSES: Readonly<Record<Viseme | "rest", MouthShape>> = {
  viseme_aa: { openY: 0.92, form: 0.25, pout: 0 },
  viseme_ih: { openY: 0.34, form: 0.85, pout: 0 },
  viseme_ou: { openY: 0.3, form: -0.35, pout: 0.85 },
  viseme_ee: { openY: 0.62, form: 0.48, pout: 0 },
  viseme_oh: { openY: 0.78, form: -0.3, pout: 0.52 },
  rest: { openY: 0, form: 0.18, pout: 0 },
} as const;

export const MOUTH_RULE = "口の形は、口形の重み（VisemeWeights）から作る。重みの合計を 1 までに収めた残りを rest の重みとし、VISEME_MOUTH_POSES の openY・form・pout を重みで足し合わせる。重みがすべて 0 なら rest と同じ。openY が 0.04 以下の間は閉じた口を描く" as const;

export const EXPRESSION_RULE = "表情は EXPRESSIONS の 5 つ。happy は目を細めて口角を上げる。wink は左目を閉じる。pout は口を尖らせる。starry は瞳に星を重ねる。neutral はどれも掛けない。まばたきの閉じ具合（0 から 1）は setBlink で受け、表情の目の開きに重ねる" as const;

export type SpeechTrigger =
  | { readonly kind: "greeting" }
  | { readonly kind: "tap" }
  | { readonly kind: "panel-open"; readonly panel: PanelId }
  | { readonly kind: "weather-open" }
  | { readonly kind: "news-reaction"; readonly newsId: string }
  | { readonly kind: "request-created"; readonly requestId: string }
  | { readonly kind: "request-replied"; readonly requestId: string }
  | { readonly kind: "notice"; readonly noticeId: string }
  | { readonly kind: "question-asked"; readonly questionId: string }
  | { readonly kind: "chat-replied"; readonly chatId: string };

export const PANEL_IDS = ["schedule", "news", "settings", "tasks", "notices", "requests"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const PANEL_GROUPS = ["local", "orca"] as const;
export type PanelGroup = (typeof PANEL_GROUPS)[number];

export const LAUNCHER_ITEMS: Readonly<Record<PanelId, { readonly group: PanelGroup; readonly label: string; readonly title: string }>> = {
  schedule: { group: "local", label: "予定", title: "今日の予定" },
  news: { group: "local", label: "ニュース", title: "最新ニュース" },
  settings: { group: "local", label: "設定", title: "設定" },
  tasks: { group: "orca", label: "タスク", title: "タスク" },
  notices: { group: "orca", label: "通知", title: "通知" },
  requests: { group: "orca", label: "依頼・チャット", title: "依頼・チャット" },
} as const;

export const LAUNCHER_SECTIONS: Readonly<Record<PanelGroup, string>> = { local: "お部屋メニュー", orca: "Orca 連携" } as const;

export const LAUNCHER = { slideMs: 260, staggerMs: 20, animatedProperties: ["transform", "opacity"] } as const;

export const HUD_LAYOUT = {
  narrowBelowPx: 768,
  fab: { desktopSizePx: 56, narrowSizePx: 52, stackGapPx: 12 },
  badge: { fab: { topPx: -3, rightPx: -3 }, item: { topPx: -2, rightPx: -2 }, maxCount: 9, overflowText: "9+" },
} as const;

export const LAUNCHER_RULE = "右下の円形のボタン（目印 launcher-handle）を押すと、ボタンの真上に、項目の行（左にピル型のラベル、右に円形のアイコン）が並んだメニュー（目印 launcher-menu）が開く。行は上から、LAUNCHER_SECTIONS.local の見出し、PANEL_IDS の順の local の項目、LAUNCHER_SECTIONS.orca の見出し、PANEL_IDS の順の orca の項目。開く時は、ボタンに近い行から順に staggerMs ずつ遅らせて、transform と opacity だけを slideMs で変える。メニューの背景は透明で、メニューの外の全面に薄い幕（目印 launcher-backdrop）を置く。幕のクリック、Esc、項目の選択、ボタンの再クリックで閉じる。閉じている間、メニューの中の要素は操作とフォーカスの対象にならない。開いた時は先頭の項目へ、閉じた時はボタンへフォーカスを移す。項目を選ぶとそのパネルを開く。パネルは、幅が narrowBelowPx 以上ならボタンのすぐ上にボタンと重ならずに幕なしで開き、未満なら画面の下端から出るシートとして幕（目印 panel-backdrop）つきで開く。未接続の間は、orca の見出しと項目を DOM に置かない。バッジは、ボタンにも項目のアイコンにも右上に置く。ボタンのバッジは未読の通知の件数（maxCount を超えたら overflowText）、通知の項目のバッジは点。件数が 0 の時と未接続の時は、どちらのバッジも DOM に置かない。幅が narrowBelowPx 未満で画面下の item スタックが出ている間、ボタンとメニューは、スタックの実際の高さ + stackGapPx だけ上へ逃がす" as const;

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
  "open-settings": { text: "音声や連携の設定をいつでも切り替えられます。", expression: "neutral" },
  "weather-unavailable": { text: "天気の情報を取得できませんでした。", expression: "pout" },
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

export type Settings = {
  readonly voice: { readonly enabled: boolean; readonly volume: number; readonly engine: TtsEngineId; readonly enginePath: string; readonly speakerStyleId: number | null };
  readonly weather: { readonly latitude: number; readonly longitude: number; readonly cityLabel: string };
  readonly news: { readonly feedUrls: readonly string[] };
  readonly mcp: { readonly enabled: boolean; readonly port: number };
  readonly orca: { readonly appPath: string };
  readonly display: { readonly framing: FramingPreference };
};

export const DEFAULT_SETTINGS: Settings = {
  voice: { enabled: true, volume: 0.8, engine: "aivis", enginePath: TTS.defaultEnginePath, speakerStyleId: null },
  weather: { latitude: 35.68, longitude: 139.76, cityLabel: "東京" },
  news: { feedUrls: [] },
  mcp: { enabled: false, port: 47821 },
  orca: { appPath: "/Applications/Orca.app" },
  display: { framing: "auto" },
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
  readonly settings: Settings;
  readonly orca: OrcaData;
};

export const EMPTY_STORE: StoreData = {
  version: 1,
  schedule: [],
  news: [],
  requests: [],
  settings: DEFAULT_SETTINGS,
  orca: EMPTY_ORCA,
} as const;

export const LEGACY_STORE_KEYS = ["login"] as const;

export const STORE_COMPAT_RULE = "store.json を読む時は、型ガードの前に次の 2 つを当てる。(1) 最上位の LEGACY_STORE_KEYS の鍵を取り除く。(2) settings がオブジェクトで display の鍵を持たなければ、DEFAULT_SETTINGS.display を足す。当てた後の値が型ガードを通れば採用し、次の保存からはその形で書く。通らなければ、これまでどおり破損として退避する。version は 1 のまま" as const;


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
  | { readonly op: "news.ingest-rss"; readonly items: readonly RssNewsInput[] }
  | { readonly op: "settings.update"; readonly settings: Settings };

export const WEATHER_ICONS = ["clear", "mostly-clear", "partly-cloudy", "cloudy", "fog", "drizzle", "rain", "snow", "showers", "snow-showers", "thunder", "unknown"] as const;
export type WeatherIcon = (typeof WEATHER_ICONS)[number];

export const WMO_CONDITIONS: readonly { readonly codes: readonly number[]; readonly label: string; readonly icon: WeatherIcon }[] = [
  { codes: [0], label: "快晴", icon: "clear" },
  { codes: [1], label: "晴れ", icon: "mostly-clear" },
  { codes: [2], label: "晴れ時々くもり", icon: "partly-cloudy" },
  { codes: [3], label: "くもり", icon: "cloudy" },
  { codes: [45, 48], label: "霧", icon: "fog" },
  { codes: [51, 53, 55, 56, 57], label: "霧雨", icon: "drizzle" },
  { codes: [61, 63, 65, 66, 67], label: "雨", icon: "rain" },
  { codes: [71, 73, 75, 77], label: "雪", icon: "snow" },
  { codes: [80, 81, 82], label: "にわか雨", icon: "showers" },
  { codes: [85, 86], label: "にわか雪", icon: "snow-showers" },
  { codes: [95, 96, 99], label: "雷雨", icon: "thunder" },
] as const;
export const WMO_UNKNOWN_LABEL = "不明" as const;
export const WMO_UNKNOWN_ICON: WeatherIcon = "unknown";

export const WEATHER = {
  endpoint: "https://api.open-meteo.com/v1/forecast",
  query: "current=temperature_2m,relative_humidity_2m,weather_code&hourly=temperature_2m,weather_code,precipitation_probability&timezone=auto&forecast_days=1",
  hourlyHours: [9, 12, 15, 18, 21],
  cacheMs: 1800000,
  refreshMinIntervalMs: 10000,
  timeoutMs: 10000,
  maxBytes: 262144,
} as const;

export type WeatherHour = { readonly hour: number; readonly condition: string; readonly icon: WeatherIcon; readonly tempC: number; readonly precipPct: number };
export type WeatherView = {
  readonly city: string;
  readonly condition: string;
  readonly icon: WeatherIcon;
  readonly tempC: number;
  readonly humidityPct: number;
  readonly hourly: readonly WeatherHour[];
  readonly fetchedAt: string;
};

export const WEATHER_SERVICE_RULE = "main は天気を 1 か所で持つ。取得の結果（成功だけ）を cacheMs の間保持し、その間の要求には保持した値を返す。取得が失敗したら、保持した値を捨てる。期限を過ぎた保持は、無いものとして扱う。refresh が true の要求は、最後に取得を始めてから refreshMinIntervalMs を過ぎていれば保持を使わずに取り直し、過ぎていなければ保持した値を返す。保持が無く、最後の取得が失敗で、その開始から refreshMinIntervalMs を過ぎていなければ、refresh の値によらずその失敗を返す。取得中に来た要求は、同じ取得の結果を待つ。設定の天気（緯度・経度・都市名）が変わったら、保持した値とセリフ用の天気を直ちに捨て、世代を 1 進める。前の世代で始めた取得の結果は、保持もセリフ用の天気への反映もせず、その要求には今の世代で取り直した結果を返す。設定の変化による破棄は、store:changed を renderer へ送る前に済ませる。セリフ用の天気は、今の世代の最後の取得が成功ならその値、失敗か未取得なら null" as const;

export const WEATHER_WIDGET_STATES = ["loading", "ready", "failed"] as const;
export type WeatherWidgetState = (typeof WEATHER_WIDGET_STATES)[number];

export const WEATHER_WIDGET = { failureRetryMs: 300000, expiryMarginMs: 1000, compactBelowPx: 768 } as const;

export const WEATHER_WIDGET_RULE = "画面の右上に天気のウィジェット（目印 weather-widget）を常に置く。loading は取得中の表示、ready は天気のアイコン・気温（°C）・天気の状態・都市名、failed は UI_MESSAGES.weatherFailed と再試行のボタン（目印 weather-retry）。幅が compactBelowPx 未満では、ready の表示をアイコンと気温だけにする。renderer は、在席が hidden でなくページが見えている間だけ天気を取る: 見えるようになった時に、値が無いか fetchedAt から WEATHER.cacheMs を過ぎていれば取り、取得できたら、返った値の fetchedAt + WEATHER.cacheMs + expiryMarginMs の時刻（すでに過ぎていれば expiryMarginMs 後）に取り直す予約を置く。失敗の後は、見えている間 failureRetryMs ごとに取り直す。hidden の間とページが見えない間は取らず、予約も持たない。保存データの settings.weather が前と変わったら、見えていれば直ちに loading にして取り直し、見えていなければ値を捨てる。ウィジェットを押すと、直下に詳細（目印 weather-popover）を開閉する。詳細は、都市名・天気の状態・気温・湿度・WEATHER.hourlyHours の時間ごとの予報（時・アイコン・気温・降水確率）・取得した時刻・更新のボタン（目印 weather-refresh。refresh を true にして取る。取得中は押せない）。詳細を開いた時、状態が ready か failed なら weather-open のセリフを要求する。詳細は、外側のクリック、Esc、メニューかパネルを開いた時に閉じる" as const;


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
  weatherGet(refresh: boolean): Promise<Result<WeatherView, FeedFailure>>;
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

export const FORBIDDEN_IMPORTS = ["@babylonjs/", "babylonjs", "three", "@pixi/", "pixi.js", "pixi-live2d-display", "phaser", "playcanvas", "ogl", "regl", "twgl.js", "meshoptimizer", "@gltf-transform/"] as const;

export const FORBIDDEN_IMPORT_RULE = "FORBIDDEN_IMPORTS の値が / で終わる時は、import の指定子がその値で始まれば一致。それ以外は、指定子がその値と同じか、その値 + / で始まれば一致。src と scripts のどの層も、一致する import を持たない。renderer の描画は WebGL2RenderingContext を直接使う" as const;

export const STAGE_FAILURES = ["asset-load-failed", "render-backend-unsupported"] as const;
export type StageFailure = (typeof STAGE_FAILURES)[number];


export const PROTOCOL_FAILURES = ["protocol-not-found"] as const;
export type ProtocolFailure = (typeof PROTOCOL_FAILURES)[number];

export const ASSET_VIOLATION_KINDS = [
  "file-missing", "file-too-large", "manifest-invalid", "part-missing", "part-unexpected", "part-id-duplicated", "side-texture-missing",
  "clip-target-missing", "mesh-out-of-range", "image-not-png-rgba", "image-too-large", "background-invalid",
] as const;
export type AssetViolationKind = (typeof ASSET_VIOLATION_KINDS)[number];
export type AssetViolation = { readonly file: string; readonly kind: AssetViolationKind; readonly detail: string };

export const ASSET_RULE = "アセットの根の下が次を満たす。rig.json は RigManifest の形で schema が RIG_ASSET.frontSchema、parts の id の集合が FRONT_PART_IDS と同じで重複が無い。side_rig.json は SideRigManifest の形で schema が RIG_ASSET.sideSchema、parts の id の集合が SIDE_PART_IDS と同じ、textureId の集合が SIDE_TEXTURE_IDS と同じ、leftOnly が true の id の集合が SIDE_LEFT_ONLY_PART_IDS と同じ。clipBy は同じ rig.json の parts の id を指す。meshCols と meshRows は 1 以上 RIG_ASSET.maxMeshCells 以下の整数。FRONT_PART_IDS と PEEK_HAND_PARTS の id の PNG が partsDir に、SIDE_TEXTURE_IDS の PNG が sidePartsDir に在り、どれも 8 ビット RGBA（カラータイプ RIG_ASSET.pngColorType）で、幅と高さが maxTextureSizePx 以下、大きさが maxPartFileBytes 以下。roomBackground は JPEG で、大きさと幅と高さが RIG_ASSET.background の上限以下。型に無い鍵（name・nameZh・src・modelName・version・bust）は在ってよい" as const;

export const SPEAKING_RULE = "speaking は、requestSpeech を呼んだ時点から、そのセリフの再生が終わるか失敗するまで true" as const;

export type LineContext = { readonly hour: number; readonly store: StoreData; readonly weather: WeatherView | null; readonly tapIndex: number; readonly link: OrcaLinkState };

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

export const SPEECH_PLAY_RULE = "renderer は、main から届いたセリフ（speech:push）と manual になった時の挨拶を、届いた順に 1 件ずつ最後まで再生する。利用者の操作起点のセリフ（tap・panel-open・weather-open・news-reaction・request-created）は、再生中のセリフを止めて直ちに再生する。割り込んだセリフが終わったら、待たせているセリフを届いた順に続ける" as const;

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
  roomBackground: "room-background",
  clock: "clock",
  date: "date",
  bubble: "bubble",
  launcherHandle: "launcher-handle",
  launcherMenu: "launcher-menu",
  launcherBackdrop: "launcher-backdrop",
  launcherItemPrefix: "launcher:",
  panel: "panel",
  panelClose: "panel-close",
  panelBackdrop: "panel-backdrop",
  badge: "badge",
  windowHide: "window-hide",
  weatherWidget: "weather-widget",
  weatherPopover: "weather-popover",
  weatherRefresh: "weather-refresh",
  weatherRetry: "weather-retry",
} as const;

export const DEV_ENV = { assetRoot: "CHARACTER_ROOM_ASSET_ROOT", userData: "CHARACTER_ROOM_USER_DATA", rule: "app.isPackaged が false の時だけ読む" } as const;

export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export const UI_MESSAGES = { sceneFailed: "お部屋を読み込めませんでした。", weatherFailed: "天気を取得できませんでした。", weatherLoading: "天気を取得中", weatherRetry: "再試行", weatherRefresh: "更新", windowHide: "お部屋を閉じる", newsEmpty: "ニュースはまだありません。", outboxQueued: "送信待ち", outboxPulled: "回収済み", outboxAcked: "受領済み", openOrca: "Orca を開く" } as const;

export type AudioPlayback = { readonly durationSec: number; read(): { readonly rms: number; readonly lowEnergy: number; readonly highEnergy: number }; stop(): void };
export interface AudioPort {
  start(wav: Uint8Array, volume: number): Promise<AudioPlayback | null>;
}

export interface RigPort {
  setMouth(weights: VisemeWeights): void;
  setExpression(expression: Expression): void;
  setBlink(closed: number): void;
  setPointer(x: number, y: number): void;
}

export const POINTER_RULE = "setPointer の x と y は、描画先の左上を (-1, -1)、右下を (1, 1) とする位置で、範囲の外は -1 と 1 に収める。頭の向きと瞳は、この位置へ滑らかに追う" as const;

export type StageFrame = { readonly load: RenderLoad; readonly pose: RigPose };

export interface StageHandles {
  readonly rig: RigPort;
  isCharacterHit(x: number, y: number): boolean;
  setVisible(visible: boolean): void;
  setOnBattery(onBattery: boolean): void;
  setFraming(preference: FramingPreference): void;
  setBottomInset(px: number): void;
  run(frame: (dtMs: number) => StageFrame): void;
}

export const STAGE_RULE = "run に渡した frame は、描画先が見えている間（setVisible が true で、ページが見えている間）だけ、画面の更新ごとに呼ぶ。描くのは、frame が返した load が idle なら RENDER_POLICY.idleFps、active なら activeFps の間隔で、frame が返した pose を使う。見えていない間は frame も描画も呼ばない（0fps）。描画先の解像度は、CSS の大きさ × min(端末の画素比, normalMaxPixelRatio)。setOnBattery が true の間は CSS の大きさ × powerSavePixelRatio。isCharacterHit の x と y は描画先の左上からの CSS の画素で、最後に描いた姿勢の当たり判定の矩形で判定する。pose.visible が false の間は false。WebGL2 のコンテキストを失った時は描画を止め、戻った時に GPU の資源を作り直して続ける" as const;

export type StageBootFailure = StageFailure;

export const STAGE_STATE = { attribute: "data-stage", ready: "ready", failed: "failed" } as const;
export const STAGE_STATE_RULE = "描画先の要素の STAGE_STATE.attribute は、起動に成功して最初の 1 枚を描いた時に ready、起動に失敗した時に failed にする。失敗した時は UI_MESSAGES.sceneFailed を吹き出しに出し、HUD と天気とセリフは動かし続ける" as const;


export const FIELD_CHAR_LIMITS = {
  id: 64, ids: 64, chatId: 64, questionId: 64, requestId: 64, messageId: 64, noticeId: 64, newsId: 64,
  title: 120, label: 120,
  description: 2000, doneMeans: 2000, detail: 2000, text: 2000, freeText: 2000,
  summary: 400, body: 400, reactionText: 400,
  category: 40, tag: 40, agent: 40, claimedBy: 40, cityLabel: 40,
  date: 40, time: 40, at: 40, createdAt: 40, updatedAt: 40, askedAt: 40, publishedAt: 40, lastActivityAt: 40,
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