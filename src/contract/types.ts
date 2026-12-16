export type Result<T, C extends string> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: C };

export const APP_ID = "com.monophilia.character-room" as const;

export const APP_PROTOCOL = {
  scheme: "app",
  host: "room",
  rendererPrefix: "/renderer/",
  assetsPrefix: "/assets/",
  modelsPrefix: "/models/",
  entry: "app://room/renderer/index.html",
} as const;

export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self' blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" as const;

export const TAURI_CONTENT_SECURITY_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src ipc: http://ipc.localhost; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" as const;

export const RELAY_WEB_CONTENT_SECURITY_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" as const;

export const TAURI_CSP_RULE ="Tauri の画面は src-tauri/tauri.conf.json の app.security.csp に TAURI_CONTENT_SECURITY_POLICY をそのまま置く。画面から中継サーバーへの HTTP と WebSocket は PlatformPort（Rust 側の plugin-http・plugin-websocket）を通し、webview の connect-src には ipc だけを許す。モデルの画像と部屋の背景は、PlatformPort の fetch で取ったバイト列から作った blob: の URL で描く" as const;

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
  defaultBackground: "background/room_bg.jpg",
  voiceManifest: "voice/manifest.json",
  voiceDir: "voice/",
} as const;

export const MODEL_FILES = {
  meta: "model.json",
  front: "rig.json",
  side: "side_rig.json",
  partsDir: "parts/",
  sidePartsDir: "side_parts/",
  background: "room_bg.jpg",
} as const;

export const MODEL_SOURCES = ["builtin", "user"] as const;
export type ModelSource = (typeof MODEL_SOURCES)[number];
export type ModelRef = { readonly source: ModelSource; readonly id: string };

export const DEFAULT_MODEL: ModelRef = { source: "builtin", id: "violet-gothic" } as const;

export const MODEL_NAME = { pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$", imageExtension: ".png" } as const;

export const MODEL_CATALOG = { builtinDir: "models", userDir: "models", maxUserModels: 50 } as const;

export const MODEL_LIMITS = {
  metaMaxBytes: 65536,
  manifestMaxBytes: 1048576,
  maxFrontParts: 256,
  maxSideParts: 128,
  maxImageFiles: 256,
  maxTotalImageBytes: 67108864,
} as const;

export const MODEL_FILE_RULE = "モデルは 1 つのフォルダで、フォルダの名前がモデルの id。id と、パーツの id と、画像の名前（拡張子を除く）は MODEL_NAME.pattern に合う。フォルダの中に MODEL_FILES.meta・front・side を置く。正面のパーツの画像は partsDir + パーツの image、横向きのパーツの画像は sidePartsDir + パーツの image。image を省いたパーツは id + MODEL_NAME.imageExtension。部屋の背景は、フォルダに MODEL_FILES.background があればそれ、無ければアセットの根の ASSET_PATHS.defaultBackground。背景はポインタの位置で拡大も移動もしない。定義ファイルの型に無い鍵は在ってよく、読まない" as const;

export type PartBounds = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
export type Vec2 = readonly [number, number];
export type DepthRange = readonly [number, number];

export const FRONT_ANCHORS = ["head", "body", "peek-hand"] as const;
export type FrontAnchor = (typeof FRONT_ANCHORS)[number];
export const PEEK_VISIBILITIES = ["hide", "clip", "only"] as const;
export type PeekVisibility = (typeof PEEK_VISIBILITIES)[number];
export const RIG_SIDES = ["R", "L"] as const;
export type RigSide = (typeof RIG_SIDES)[number];
export const EYE_ALPHA_KINDS = ["open", "closed", "crease", "starry"] as const;
export type EyeAlphaKind = (typeof EYE_ALPHA_KINDS)[number];
export const MOUTH_SHAPES = ["open", "teeth", "pout", "closed"] as const;
export type MouthShapeKind = (typeof MOUTH_SHAPES)[number];
export const SPRING_IDS = ["cloth", "ribbon", "bangsC", "bangsSide", "sideInner", "sideOuter", "backMid", "backTip", "sideHair", "sideSkirt"] as const;
export type SpringId = (typeof SPRING_IDS)[number];
export const SIDE_GUARD_KINDS = ["inner", "outer"] as const;
export type SideGuardKind = (typeof SIDE_GUARD_KINDS)[number];

export type ParallaxSpec = { readonly x: DepthRange; readonly y: DepthRange };
export type EyeSpec = { readonly side: RigSide; readonly squash: boolean; readonly gaze: boolean; readonly alpha: EyeAlphaKind };
export type SideGuardSpec = { readonly side: RigSide; readonly kind: SideGuardKind };
export type HairSpec = {
  readonly bendSpring: SpringId | null;
  readonly tipSpring: SpringId;
  readonly driveLimit: number | null;
  readonly sideGuard: SideGuardSpec | null;
  readonly bendGain: number;
  readonly bendPow: number;
  readonly sweepGain: number;
  readonly sweepPow: number;
  readonly liftGain: number;
  readonly liftPow: number;
};
export type SwaySpec = {
  readonly spring: SpringId;
  readonly pow: number;
  readonly gainX: number;
  readonly walkGainX: number;
  readonly liftSpring: SpringId;
  readonly liftGain: number;
  readonly scale: number;
};

export type FrontPartJson = {
  readonly id: string;
  readonly image?: string;
  readonly anchor: FrontAnchor;
  readonly zIndex: number;
  readonly pivot: Vec2;
  readonly meshCols: number;
  readonly meshRows: number;
  readonly bounds: PartBounds;
  readonly visible?: boolean;
  readonly opacity?: number;
  readonly clipBy?: string;
  readonly peek?: PeekVisibility;
  readonly parallax?: ParallaxSpec;
  readonly eye?: EyeSpec;
  readonly mouth?: MouthShapeKind;
  readonly brow?: boolean;
  readonly hair?: HairSpec;
  readonly arm?: RigSide;
  readonly chestLift?: boolean;
  readonly sway?: SwaySpec;
  readonly hand?: RigSide;
};

export type FrontRigJson = {
  readonly schema: 3;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly headPivot: Vec2;
  readonly eyeLCenter: Vec2;
  readonly eyeRCenter: Vec2;
  readonly mouthCenter: Vec2;
  readonly parts: readonly FrontPartJson[];
};

export type FrontPart = {
  readonly id: string;
  readonly image: string;
  readonly anchor: FrontAnchor;
  readonly zIndex: number;
  readonly pivot: Vec2;
  readonly meshCols: number;
  readonly meshRows: number;
  readonly bounds: PartBounds;
  readonly visible: boolean;
  readonly opacity: number;
  readonly clipBy: string | null;
  readonly peek: PeekVisibility;
  readonly parallax: ParallaxSpec;
  readonly eye: EyeSpec | null;
  readonly mouth: MouthShapeKind | null;
  readonly brow: boolean;
  readonly hair: HairSpec | null;
  readonly arm: RigSide | null;
  readonly chestLift: boolean;
  readonly sway: SwaySpec | null;
  readonly hand: RigSide | null;
};

export type FrontRig = {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly headPivot: Vec2;
  readonly eyeLCenter: Vec2;
  readonly eyeRCenter: Vec2;
  readonly mouthCenter: Vec2;
  readonly parts: readonly FrontPart[];
};

export const FRONT_PART_DEFAULTS = {
  visible: true,
  opacity: 1,
  peek: { head: "clip", body: "hide", "peek-hand": "only" },
  parallax: { x: [0.82, 0.82], y: [0.72, 0.72] },
} as const satisfies { readonly visible: boolean; readonly opacity: number; readonly peek: Readonly<Record<FrontAnchor, PeekVisibility>>; readonly parallax: ParallaxSpec };

export const FRONT_ANCHOR_FIELDS = {
  head: ["parallax", "eye", "mouth", "brow", "hair"],
  body: ["arm", "chestLift", "sway"],
  "peek-hand": ["hand"],
} as const satisfies Readonly<Record<FrontAnchor, readonly (keyof FrontPartJson)[]>>;

export const SIDE_PART_ROLES = [
  "arm_far", "arm_near", "thigh_far", "thigh_near", "shin_far", "shin_near", "skirt", "torso", "head_face",
  "eye_open", "eye_closed", "mouth_open", "hair_back", "hair_side", "hair_bangs", "hip_chain", "garter",
] as const;
export type SidePartRole = (typeof SIDE_PART_ROLES)[number];
export const SIDE_HAIR_ROLES = ["hair_back", "hair_side", "hair_bangs"] as const;
export type SideHairRole = (typeof SIDE_HAIR_ROLES)[number];

export type SideBendSpec = { readonly swayGain: number; readonly velGain: number; readonly pow: number };

export const SIDE_HAIR_BEND: Readonly<Record<SideHairRole, SideBendSpec>> = {
  hair_back: { swayGain: 11.5, velGain: 19.0, pow: 1.45 },
  hair_side: { swayGain: 9.5, velGain: 14.0, pow: 1.45 },
  hair_bangs: { swayGain: 5.2, velGain: 7.5, pow: 1.35 },
} as const;

export type SidePartJson = {
  readonly id: string;
  readonly image?: string;
  readonly role: SidePartRole;
  readonly zIndex: number;
  readonly bounds: PartBounds;
  readonly pivot: Vec2;
  readonly meshCols: number;
  readonly meshRows: number;
  readonly shade?: number;
  readonly leftOnly?: boolean;
  readonly visible?: boolean;
  readonly bend?: SideBendSpec;
};

export type SideRigJson = {
  readonly schema: 2;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly floorY: number;
  readonly bodyHeight: number;
  readonly hipsPivot: Vec2;
  readonly kneePivot: Vec2;
  readonly shoulderPivot: Vec2;
  readonly neckPivot: Vec2;
  readonly headPivot: Vec2;
  readonly parts: readonly SidePartJson[];
};

export type SidePart = {
  readonly id: string;
  readonly image: string;
  readonly role: SidePartRole;
  readonly zIndex: number;
  readonly bounds: PartBounds;
  readonly pivot: Vec2;
  readonly meshCols: number;
  readonly meshRows: number;
  readonly shade: number;
  readonly leftOnly: boolean;
  readonly visible: boolean;
  readonly bend: SideBendSpec | null;
};

export type SideRig = Omit<SideRigJson, "schema" | "parts"> & { readonly parts: readonly SidePart[] };

export const SIDE_PART_DEFAULTS = { shade: 1, leftOnly: false, visible: true } as const;

export const FRAMING_PREFERENCES = ["auto", "waist", "chest"] as const;
export type FramingPreference = (typeof FRAMING_PREFERENCES)[number];
export const FRAMINGS = ["waist", "chest"] as const;
export type Framing = (typeof FRAMINGS)[number];

export type FrontFramingLayout = { readonly bottomY: number; readonly refWidth: number; readonly refHeight: number };
export type HitBox = { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };

export type ModelLayout = {
  readonly front: Readonly<Record<Framing, FrontFramingLayout>>;
  readonly side: { readonly heightRatio: Readonly<Record<Framing, number>> };
  readonly peek: { readonly clipY: number; readonly headRefSpan: number };
  readonly hit: {
    readonly front: { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: Readonly<Record<Framing, number>> };
    readonly peek: HitBox;
    readonly sideHalfWidthRatio: number;
  };
};

export type ModelLayoutJson = {
  readonly front?: { readonly waist?: Partial<FrontFramingLayout>; readonly chest?: Partial<FrontFramingLayout> };
  readonly side?: { readonly heightRatio?: Partial<Readonly<Record<Framing, number>>> };
  readonly peek?: Partial<ModelLayout["peek"]>;
  readonly hit?: {
    readonly front?: { readonly minX?: number; readonly maxX?: number; readonly minY?: number; readonly maxY?: Partial<Readonly<Record<Framing, number>>> };
    readonly peek?: Partial<HitBox>;
    readonly sideHalfWidthRatio?: number;
  };
};

export const DEFAULT_MODEL_LAYOUT: ModelLayout = {
  front: {
    waist: { bottomY: 755, refWidth: 580, refHeight: 655 },
    chest: { bottomY: 568, refWidth: 300, refHeight: 465 },
  },
  side: { heightRatio: { waist: 0.66, chest: 0.54 } },
  peek: { clipY: 331, headRefSpan: 290 },
  hit: {
    front: { minX: 390, maxX: 762, minY: 106, maxY: { waist: 755, chest: 565 } },
    peek: { minX: 400, maxX: 752, minY: 106, maxY: 350 },
    sideHalfWidthRatio: 0.32,
  },
} as const;

export const MODEL_LAYOUT_RULE = "モデルの画角・切り取り・当たり判定の値（ModelLayout）は、model.json の layout の同じ位置の数があればその数、無ければ DEFAULT_MODEL_LAYOUT の同じ位置の数。鍵ごとに別々に決め、layout が無ければ全部が既定の値" as const;

export type ModelMetaJson = { readonly schema: 1; readonly displayName: string; readonly layout?: ModelLayoutJson };

export type RigModel = {
  readonly displayName: string;
  readonly front: FrontRig;
  readonly side: SideRig;
  readonly layout: ModelLayout;
};

export const RIG_ASSET = {
  metaSchema: 1,
  frontSchema: 3,
  sideSchema: 2,
  pngColorType: 6,
  pngBitDepth: 8,
  maxTextureSizePx: 2048,
  maxPartFileBytes: 1048576,
  maxMeshCells: 64,
  background: { maxBytes: 2097152, maxWidthPx: 3840, maxHeightPx: 2160 },
} as const;

export const RIG_PARAM_RANGES = {
  zIndex: [-10000, 10000],
  coordinate: [-10000, 10000],
  extent: [1, 8192],
  opacity: [0, 1],
  shade: [0, 2],
  parallax: [-2, 2],
  hairBendGain: [-0.2, 0.2],
  pow: [0.25, 4],
  hairSweepGain: [0, 20],
  hairLiftGain: [0, 10],
  driveLimit: [0.01, 3],
  swayGain: [0, 20],
  swayLiftGain: [0, 10],
  swayScale: [0, 3],
  sideBendGain: [0, 40],
  layoutRatio: [0.01, 1.5],
} as const satisfies Readonly<Record<string, readonly [number, number]>>;

export const RIG_PARAM_RULE = "数の欄は RIG_PARAM_RANGES の両端を含む範囲に入る有限の数。zIndex は zIndex。pivot・bounds の x と y・headPivot・eyeLCenter・eyeRCenter・mouthCenter・floorY・hipsPivot・kneePivot・shoulderPivot・neckPivot・headPivot（横向き）・layout の bottomY・clipY・hit の minX・maxX・minY・maxY は coordinate。bounds の w と h・canvasWidth・canvasHeight・bodyHeight・layout の refWidth・refHeight・headRefSpan は extent。opacity は opacity。shade は shade。parallax の x と y の 2 つの数は parallax。hair の bendGain は hairBendGain、bendPow・sweepPow・liftPow は pow、sweepGain は hairSweepGain、liftGain は hairLiftGain、driveLimit（null でない時）は driveLimit。sway の pow は pow、gainX・walkGainX は swayGain、liftGain は swayLiftGain、scale は swayScale。bend の swayGain・velGain は sideBendGain、pow は pow。layout の heightRatio と sideHalfWidthRatio は layoutRatio。hit の箱は minX < maxX、minY < maxY（front は maxY の waist と chest の両方）。meshCols と meshRows は 1 以上 RIG_ASSET.maxMeshCells 以下の整数" as const;

export const MODEL_VIOLATION_KINDS = [
  "file-missing", "file-too-large", "manifest-invalid", "model-name-invalid", "path-outside-root",
  "part-name-invalid", "part-id-duplicated", "part-count-out-of-range", "field-not-allowed", "field-missing",
  "param-out-of-range", "clip-target-missing", "clip-chain", "mesh-out-of-range",
  "image-name-invalid", "image-not-png-rgba", "image-too-large", "images-too-large", "background-invalid",
] as const;
export type ModelViolationKind = (typeof MODEL_VIOLATION_KINDS)[number];
export type ModelViolation = { readonly file: string; readonly kind: ModelViolationKind; readonly detail: string };

export const MODEL_CHECK_RULE = "モデルのフォルダの検査は次の順に行い、見つけた違反をこの順に並べる。違反が 0 件ならそのモデルは使える。(1) フォルダの名前が MODEL_NAME.pattern に合わなければ model-name-invalid で、ほかを調べない。フォルダの実パス（シンボリックリンクを解いたもの）が、モデルの根の実パス + 区切り + フォルダの名前でなければ path-outside-root で、ほかを調べない。(2) model.json・rig.json・side_rig.json: 無ければ file-missing、大きさが MODEL_LIMITS.metaMaxBytes（model.json）か manifestMaxBytes（ほか 2 つ）を超えれば file-too-large、JSON として読めないか ModelMetaJson・FrontRigJson・SideRigJson の形（schema が RIG_ASSET の metaSchema・frontSchema・sideSchema、displayName が 1 文字以上 FIELD_CHAR_LIMITS.displayName 文字以下）でなければ manifest-invalid。3 つのどれかに違反があれば (3) 以降を調べない。(3) パーツ: 正面のパーツが 1 個以上 maxFrontParts 個以下、横向きが 1 個以上 maxSideParts 個以下でなければ part-count-out-of-range。id が MODEL_NAME.pattern に合わなければ part-name-invalid。同じ定義ファイルの中で id が重なれば part-id-duplicated（正面と横向きの間の重なりは違反でない）。正面のパーツが FRONT_ANCHOR_FIELDS で自分の anchor に無い欄を持てば field-not-allowed、eye・mouth・brow（true）のうち 2 つ以上を持っても field-not-allowed、hair の driveLimit と sideGuard が両方とも null でなくても field-not-allowed。anchor が peek-hand で hand が無ければ field-missing。横向きのパーツが SIDE_HAIR_ROLES に無い role で bend を持てば field-not-allowed。RIG_PARAM_RULE に合わない数は param-out-of-range、meshCols と meshRows は mesh-out-of-range。clipBy が同じ rig.json に無い id か自分を指せば clip-target-missing、clipBy の相手が clipBy を持てば clip-chain（連なりと循環を許さない）。image が MODEL_NAME.pattern + MODEL_NAME.imageExtension に合わなければ image-name-invalid。layout の数が RIG_PARAM_RULE に合わなければ param-out-of-range。(4) 画像: パーツが指す画像（同じ名前は 1 回）の数が MODEL_LIMITS.maxImageFiles を超えれば images-too-large。それぞれ、無ければ file-missing、RIG_ASSET.maxPartFileBytes を超えれば file-too-large、PNG で 8 ビット・カラータイプ pngColorType でなければ image-not-png-rgba、幅か高さが maxTextureSizePx を超えれば image-too-large。大きさの合計が maxTotalImageBytes を超えれば images-too-large。(5) MODEL_FILES.background が在れば、JPEG で、大きさと幅と高さが RIG_ASSET.background の上限以下でなければ background-invalid。違反の file はモデルのフォルダからの相対パス、detail は id・値・上限など原因の短い文で、画像の中身と JSON の本文を含めない" as const;

export const RIG_DRAW_RULE = "正面リグは rig.json の parts を zIndex の小さい順に描き、zIndex が同じパーツは rig.json に書かれた順で描く。visible が false のパーツは描かない。clipBy を持つパーツは、clipBy のパーツ（変形した後の形）のアルファが 0.08 以上の画素だけに描く。覗き込みの間は、peek が hide のパーツを描かず、clip のパーツはリグ座標の y が layout.peek.clipY を超える画素を描かず、only のパーツはそのまま描く。覗き込み以外では、peek が only のパーツを描かない。横向きリグは side_rig.json の parts を zIndex の小さい順（同じなら書かれた順）に描き、visible が false のパーツは描かず、leftOnly が true のパーツは左向きの時だけ描く。左向きは x を反転して描く。正面と横向きのパーツの GPU の資源は別々に持ち、正面と横向きに同じ id があってもよい" as const;

export const FRONT_PART_RULE = "正面のパーツの頂点の置き方は anchor で決まる。head: 置く点は、eye があれば目の置き方（side の目の中心 eyeRCenter か eyeLCenter の y を軸に、squash なら開き具合で縦に縮め、gaze なら瞳の向きへずらす）、mouth があれば口の形の置き方（open・teeth・pout・closed）、brow なら眉の上下、どれも無ければそのままの点。次に hair があれば髪を曲げ、headPivot の周りに roll で回し、parallax の x と y（根元 v=0 から毛先 v=1 へ直線で変える深さ）で yaw と pitch に追従させる。body: arm があれば pivot の周りに腕を振り（R は −1、L は +1 の向き）、chestLift なら息で胸を上げ、そうでなければ体の上下に従い、sway があれば揺らす。peek-hand: hand の向き（R は −1、L は +1）で小さく揺らす。髪の駆動: drive(バネ) は、sideGuard があれば HAIR_RULE の横髪のガードを side と kind で当てた値、driveLimit があれば −driveLimit から driveLimit に収めた値、どちらも無ければバネの変位。曲げの角度の駆動 bendDrive は bendSpring が null なら 0、そうでなければ drive(bendSpring)。毛先の駆動 tipDrive は drive(tipSpring)。曲げた点は、pivot の周りに bendDrive × bendGain × v^bendPow だけ回し、x に tipDrive × v^sweepPow × sweepGain を足し、y から |tipDrive| × v^liftPow × liftGain を引く。揺れ: p = v^pow として、x に spring の変位 × p × gainX × scale + sin(歩行の位相) × 歩行の振幅 × p × walkGainX を足し、y から |liftSpring の変位| × p × liftGain × scale を引く。アルファは、覗き込みの規則（RIG_DRAW_RULE）、eye の alpha（open・closed・crease・starry）、mouth の形（open・teeth・pout・closed）で決め、opacity を掛ける。どの式の係数も、基点 37b9858 の src/renderer/rig/front-deform.ts の同じ働きの分岐と同じで、RIG_GOLDEN の基準値と一致する" as const;

export const SIDE_PART_RULE = "横向きのパーツの頂点の置き方とアルファは role で決まる。hair_back・hair_side・hair_bangs の曲げは、bend があればその swayGain・velGain・pow、無ければ SIDE_HAIR_BEND の role の値を使い、(sideHair の変位 × swayGain − 横の速さ × velGain) × v^pow。ほかの式の係数は、基点 37b9858 の src/renderer/rig/side-deform.ts と同じで、RIG_GOLDEN の基準値と一致する" as const;

export const RIG_GOLDEN = {
  file: "tests/fixtures/rig-golden/violet-gothic.json",
  framesFile: "tests/fixtures/rig-golden/frames.ts",
  baseCommit: "37b9858",
  roundDigits: 4,
  tolerance: 0.001,
} as const;

export const RIG_GOLDEN_RULE = "基準値（RIG_GOLDEN.file）は、基点 RIG_GOLDEN.baseCommit のコードと assets/rig で、framesFile の姿勢ごとに一度だけ作る。中身は、正面の姿勢ごとの全パーツ（rig.json の parts と PEEK_HAND_PARTS）の id・アルファ・変形した頂点、横向きの姿勢ごとの全パーツの id・アルファ・変形した頂点（アルファが 0.005 以下で変形しないパーツは頂点を持たない）、画角の入力ごとの stageTransform と hitRect の結果で、数は roundDigits 桁に丸める。移行したモデルと新しいエンジンが同じ入力で出す値は、同じ id のパーツについて、アルファと頂点のどの数も基準値との差が tolerance 以下で、パーツの id の集合が同じ。基準値のファイルは tests/fixtures の下だけに置き、assets・out・パッケージに入れない" as const;

export const RIG_LAYOUT = {
  narrowBelowPx: 768,
  front: {
    waist: { heightRatio: 0.78, widthRatio: 0.72 },
    chest: { heightRatio: 0.72, widthRatio: 0.92 },
    minScale: 0.05,
  },
  side: { minScale: 0.25, maxScale: 0.96, floorMarginPx: 22, minFloorInsetPx: 18 },
  peek: {
    bottom: { widthRatio: 0.34, minPx: 185, maxPx: 290 },
    side: { heightRatio: 0.31, minPx: 170, maxPx: 265, anchorYRatio: 0.54 },
    edgeOverlapPx: 2,
  },
  hit: { padXPx: 24, padYPx: 20 },
} as const;

export const FRAMING_RULE = "画角は、設定の display.framing が waist か chest ならその値。auto なら、描画先の CSS の幅が RIG_LAYOUT.narrowBelowPx 未満で chest、以上で waist。正面リグの拡大率は min(高さ × RIG_LAYOUT.front[画角].heightRatio ÷ layout.front[画角].refHeight, 幅 × RIG_LAYOUT.front[画角].widthRatio ÷ layout.front[画角].refWidth) に姿勢の scaleMul を掛けた値（RIG_LAYOUT.front.minScale 以上）で、リグ座標の (canvasWidth ÷ 2, layout.front[画角].bottomY) を画面の (幅 × anchorXRatio, 高さ + offsetYPx) に合わせる。横向きリグの拡大率は、高さ × layout.side.heightRatio[画角] ÷ bodyHeight を RIG_LAYOUT.side の minScale と maxScale の間に収めて scaleMul を掛けた値で、リグ座標の (canvasWidth ÷ 2, floorY) を画面の (幅 × anchorXRatio, 高さ − 床の余白 + offsetYPx) に合わせる。床の余白は、下端の空き（setBottomInset の値）が 0 なら floorMarginPx、正なら max(minFloorInsetPx, 下端の空き)。覗き込みの頭の大きさは layout.peek.headRefSpan を基準にし、回転の軸はリグ座標の (canvasWidth ÷ 2, layout.peek.clipY)。当たり判定の矩形は、正面と覗き込みが layout.hit.front（maxY は画角で選ぶ）と layout.hit.peek を画面へ写した 4 隅の外接矩形を RIG_LAYOUT.hit の padXPx・padYPx だけ広げたもの、横向きが幅 canvasWidth × layout.hit.sideHalfWidthRatio × 2 × 拡大率で床から bodyHeight × 拡大率の高さの矩形を padYPx だけ上下に広げたもの。layout は、いま描いているモデルの ModelLayout（MODEL_LAYOUT_RULE）" as const;

export const MODEL_STATES = ["ready", "invalid"] as const;
export type ModelState = (typeof MODEL_STATES)[number];

export const MODEL_PROBLEMS = [...MODEL_VIOLATION_KINDS, "model-not-found", "model-load-failed"] as const;
export type ModelProblem = (typeof MODEL_PROBLEMS)[number];

export type ModelEntry = {
  readonly ref: ModelRef;
  readonly displayName: string;
  readonly state: ModelState;
  readonly problem: ModelViolationKind | null;
  readonly rootUrl: string;
  readonly backgroundUrl: string;
};

export type ModelCatalog = { readonly entries: readonly ModelEntry[]; readonly userDir: string };

export type ActiveModel = { readonly entry: ModelEntry; readonly requested: ModelRef; readonly problem: ModelProblem | null };

export const MODEL_CATALOG_RULE = "main は、model:list を受けるたびにモデルを探し直す。内蔵は アセットの根 + / + MODEL_CATALOG.builtinDir、ユーザーは userData + / + MODEL_CATALOG.userDir（無ければ空の一覧で、作らない）の直下の項目を見る。名前が . で始まる項目と、シンボリックリンクを解いた先がフォルダでない項目は見ない。並びは内蔵が先、ユーザーが後で、それぞれ名前の UTF-16 の符号単位の昇順。ユーザーのモデルは並べた先頭から maxUserModels 個までを調べ、残りは一覧に出さずにログに書く。各モデルを MODEL_CHECK_RULE で調べ、違反が 0 件なら state が ready で problem が null、1 件以上なら invalid で problem は最初の違反の kind。displayName は model.json が形に合えばその displayName、合わなければフォルダの名前（FIELD_CHAR_LIMITS.displayName で切る）。rootUrl は RELAY.modelsPrefix + source + / + encodeURIComponent(フォルダの名前) + /（中継サーバーの根からのパス）。backgroundUrl は、ready でフォルダに MODEL_FILES.background が在れば rootUrl + MODEL_FILES.background、それ以外は RELAY.assetsPrefix + ASSET_PATHS.defaultBackground。userDir は中継サーバーのデータフォルダ + / + MODEL_CATALOG.userDir の絶対パス。invalid のモデルは、ログに source・id・kind を 1 行ずつ書く（画像の中身・JSON の本文・file の外のパスを書かない）" as const;

export const ACTIVE_MODEL_RULE = "描くモデルは、一覧に settings.display.model と source と id が同じで ready のモデルがあればそれで、problem は null。無ければ DEFAULT_MODEL のモデルで、problem は、同じ source と id のモデルが invalid ならその problem、一覧に無ければ model-not-found。一覧を取れなかった時は、DEFAULT_MODEL の rootUrl と既定の背景で作ったモデルを描く。選んだモデルを renderer が読めなかった時（画像が読めない、検査に通らない、GPU の資源を作れない）は、DEFAULT_MODEL のモデルを読み、problem は model-load-failed（GPU の資源は、作れた分を消してから戻す）。DEFAULT_MODEL も読めなければ、STAGE_STATE_RULE の失敗。problem が null でない時、settings.display.model は書き換えない" as const;

export const MODEL_SWITCH_RULE = "renderer は、起動した時と、保存データの settings.display.model が前に読んだものと変わった時と、設定のパネルの再読込を押した時に、model:list で一覧を取り、ACTIVE_MODEL_RULE で描くモデルを決めて、ステージの loadModel で読む。読み終えるまでは前のモデルを描き続け、読めたら同じ画面の更新から新しいモデルを描き、前のモデルのテクスチャ・バッファ・頂点配列・シェーダのプログラムを消す。読んでいる途中に次の切り替えが来たら、後の切り替えだけを使い、先に読み終えた分は描かずに消す。部屋の背景の img の src は、描くモデルの backgroundUrl にする。problem が null でない時は UI_MESSAGES.modelFallback を吹き出しに出す（同じ problem と requested の組では 1 回だけ。再読込を押した時はもう一度出す）。描画先の要素の STAGE_STATE.modelAttribute は、描いているモデルの source + : + id。アプリの再起動は要らない" as const;

export const MODEL_PROTOCOL_RULE = "app://room + APP_PROTOCOL.modelsPrefix + source + / + id + / + 残りのパスの要求は、source が MODEL_SOURCES、id が MODEL_NAME.pattern に合う時だけ扱う。残りのパスは URL のデコードをした後で、空でなく、NUL と \\ を含まず、/ で分けたどの部分も空・.・.. でなく、拡張子（最後の . から後）が .json・.png・.jpg のどれか。モデルの根は、builtin ならアセットの根 + / + MODEL_CATALOG.builtinDir、user なら userData + / + MODEL_CATALOG.userDir。ファイルの実パス（シンボリックリンクを解いたもの）が、モデルの根の実パス + 区切り + id の下に無ければ、または実パスがふつうのファイルでなければ 404。renderer と assets の配信も、ファイルの実パスがそれぞれの根の実パスの下に無ければ 404。どの応答にも CONTENT_SECURITY_POLICY を付け、その値は変えない" as const;

export const MODEL_PANEL_RULE = "設定のパネルの表示の欄に、画角の選択に続けて、モデルの選択（目印 model-select）、いまの状態（目印 model-status）、再読込のボタン（目印 model-reload）、ユーザーのモデルのフォルダの案内（目印 model-folder。UI_MESSAGES.modelFolderGuide と、一覧の userDir を出す）、フォルダを開くボタン（目印 model-folder-open）を置く。選択の項目は一覧の並びで、文は displayName（ユーザーのモデルは続けて UI_MESSAGES.modelUserSuffix）。invalid のモデルは押せない項目にし、文の後ろに（MODEL_PROBLEM_MESSAGES[problem]）を付ける。settings.display.model と同じモデルが一覧に無い時は、先頭に UI_MESSAGES.modelMissing + id の押せない項目を置いて選んだ状態にする。項目を選ぶと、settings.display.model をそのモデルの source と id にして直ちに保存する。状態は、problem が null なら UI_MESSAGES.modelShowing + displayName、null でなければ UI_MESSAGES.modelFallbackStatus + MODEL_PROBLEM_MESSAGES[problem]。再読込は、一覧を取り直して、描くモデルを読み直す（同じモデルでも読み直す）。読み直している間は再読込を押せない。フォルダを開くは、PlatformPort の capabilities().openModelsFolder が true の時（デスクトップで接続の mode が local の時）だけ出し、PlatformPort.openModelsFolder がデータフォルダの下の MODEL_CATALOG.userDir を作ってから OS のファイルの画面で開き、失敗したら UI_MESSAGES.modelFolderFailed を吹き出しに出す。一覧を取れない間は、選択に DEFAULT_MODEL だけを出す" as const;

export const MODEL_PROBLEM_MESSAGES: Readonly<Record<ModelProblem, string>> = {
  "file-missing": "必要なファイルが足りません",
  "file-too-large": "ファイルが大きすぎます",
  "manifest-invalid": "定義ファイルの形が正しくありません",
  "model-name-invalid": "フォルダの名前に使えない文字があります",
  "path-outside-root": "モデルのフォルダの外を指しています",
  "part-name-invalid": "パーツの名前に使えない文字があります",
  "part-id-duplicated": "パーツの名前が重なっています",
  "part-count-out-of-range": "パーツの数が範囲の外です",
  "field-not-allowed": "パーツに使えない設定があります",
  "field-missing": "パーツに必要な設定がありません",
  "param-out-of-range": "設定の値が範囲の外です",
  "clip-target-missing": "切り抜きの相手のパーツがありません",
  "clip-chain": "切り抜きの指定が連なっています",
  "mesh-out-of-range": "格子の細かさが範囲の外です",
  "image-name-invalid": "画像の名前に使えない文字があります",
  "image-not-png-rgba": "画像が 8 ビットの RGBA の PNG ではありません",
  "image-too-large": "画像の幅か高さが大きすぎます",
  "images-too-large": "画像の数か合計の大きさが上限を超えています",
  "background-invalid": "背景の画像が JPEG でないか、大きすぎます",
  "model-not-found": "モデルが見つかりません",
  "model-load-failed": "モデルを描けませんでした",
} as const;

export const MODEL_FOLDER_FAILURES = ["model-folder-failed"] as const;
export type ModelFolderFailure = (typeof MODEL_FOLDER_FAILURES)[number];

export const VALIDATE_ASSETS_RULE = "scripts/validate-assets.ts は、引数のフォルダに MODEL_FILES.meta が在ればそのフォルダを 1 つのモデルとして、無ければアセットの根として、アセットの根 + / + MODEL_CATALOG.builtinDir の直下のすべてのモデルと ASSET_PATHS.defaultBackground（JPEG で RIG_ASSET.background の上限以下。違反は background-invalid）を、MODEL_CHECK_RULE で調べる。違反ごとに標準エラーへ 1 行（モデルの名前、file、kind、detail）を書き、違反が 0 件なら exit 0、1 件以上なら exit 1、引数が無いかフォルダでなければ exit 2。アセットの根にモデルが 1 つも無ければ、違反（file は MODEL_CATALOG.builtinDir、kind は file-missing）にする" as const;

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
  rest: { epsilon: 0.005, withinSec: 3 },
} as const;

export const HAIR_RULE = "髪・服・リボンのバネ（HAIR_PHYSICS.springs）の目標値は、頭の角速度（yaw・roll・pitch）、キャラクターの横の速度、歩行の位相と振幅、タップの跳ね、頭の傾き（roll）による重力だけから作る。経過時間だけで決まる項（風のサイン波）を目標値に入れない。backTip の目標値は backMid の変位から作る。横向きリグの sideHair と sideSkirt の目標値は歩行の振幅に比例し、振幅が 0 なら 0。入力がすべて 0 になってから rest.withinSec 以内に、どのバネも変位と速度の絶対値が rest.epsilon 未満になる。バネの減衰比 damp ÷ (2 × √k) は dampingRatio の範囲。正面のパーツの hair が sideGuard を持つ時（横髪のガード）、その駆動は、顔の外へ向かう側は maxOutward[sideGuard.kind] まで通し、顔の内へ向かう側は inwardGain を掛けて maxInward までに抑える。外へ向かう側は sideGuard.side が R なら x の負、L なら x の正。どのモデルでもバネは HAIR_PHYSICS.springs の 10 個で、パーツはその中から使うバネを選ぶ" as const;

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
  | { readonly kind: "notice"; readonly noticeId: string }
  | { readonly kind: "question-asked"; readonly questionId: string }
  | { readonly kind: "chat-replied"; readonly chatId: string }
  | { readonly kind: "voice-test" };

export const PANEL_IDS = ["schedule", "news", "settings", "tasks", "notices", "chat", "todo"] as const;
export type PanelId = (typeof PANEL_IDS)[number];

export const LAUNCHER_PANEL_IDS = ["schedule", "news", "settings", "tasks", "notices", "chat"] as const;
export type LauncherPanelId = (typeof LAUNCHER_PANEL_IDS)[number];

export const PANEL_GROUPS = ["local", "orca"] as const;
export type PanelGroup = (typeof PANEL_GROUPS)[number];

export const LAUNCHER_ITEMS: Readonly<Record<PanelId, { readonly group: PanelGroup; readonly label: string; readonly title: string }>> = {
  schedule: { group: "local", label: "予定", title: "今日の予定" },
  news: { group: "local", label: "ニュース", title: "最新ニュース" },
  settings: { group: "local", label: "設定", title: "設定" },
  tasks: { group: "orca", label: "タスク", title: "タスク" },
  notices: { group: "orca", label: "通知", title: "通知" },
  chat: { group: "orca", label: "チャット", title: "チャット" },
  todo: { group: "local", label: "Todo", title: "Todo" },
} as const;

export const LAUNCHER_SECTIONS: Readonly<Record<PanelGroup, string>> = { local: "お部屋メニュー", orca: "Orca 連携" } as const;

export const LAUNCHER = { slideMs: 260, staggerMs: 20, animatedProperties: ["transform", "opacity"] } as const;

export const HUD_LAYOUT = {
  narrowBelowPx: 768,
  tightBelowPx: 600,
  midBelowPx: 1120,
  fab: { desktopSizePx: 56, narrowSizePx: 52 },
  badge: { fab: { topPx: -3, rightPx: -3 }, item: { topPx: -2, rightPx: -2 }, maxCount: 9, overflowText: "9+" },
  topBar: { heightPx: { regular: 40, compact: 36, tight: 32 }, gapPx: 8, edgePx: 16, bubbleGapPx: 8 },
  chatBar: { heightPx: 44, maxWidthPx: 640, sideRailPx: 96, narrowLeftPx: 10, narrowRightPx: 76, bottomPx: 12, gapPx: 8 },
  panel: { widthPx: 368, rightPx: 20, clearancePx: 12 },
  splitPanel: { maxWidthPx: 960, maxHeightPx: 640, listWidthPx: 320, bottomPx: 86, rightPx: 20, topClearancePx: 84 },
} as const;

export const SPLIT_PANEL_IDS = ["chat", "news", "notices"] as const;
export type SplitPanelId = (typeof SPLIT_PANEL_IDS)[number];

export const LIST_PANEL_IDS = ["schedule", "news", "tasks", "notices", "chat", "todo"] as const;
export type ListPanelId = (typeof LIST_PANEL_IDS)[number];

export const LIST_GLASS = {
  panelRgb: [255, 252, 248],
  panelAlpha: 0.56,
  rowAlpha: 0.42,
  selectedRgb: [239, 231, 250],
  selectedAlpha: 0.7,
  blurPx: 16,
  inkRgb: [36, 26, 54],
  previousPanelAlpha: 0.91,
  minContrastOverBlack: 4.5,
} as const;

export const LIST_GLASS_RULE = "LIST_PANEL_IDS のパネルの枠（目印 panel。属性 data-panel にパネルの id、data-list に true）の背景は rgba(panelRgb, panelAlpha)、backdrop-filter は blur(blurPx)。パネルの中の行のボタン（news-item・chat-select・notice-select・task-row・schedule の行・todo の行）の背景は rgba(255, 255, 255, rowAlpha)、選んだ行は rgba(selectedRgb, selectedAlpha)。文字の色は inkRgb。値は hud.css の CSS 変数 --list-glass-bg・--list-row-bg・--list-selected-bg・--list-ink に置き、tests/unit/hud/hud-css.test.ts が LIST_GLASS と突き合わせる。panelAlpha は previousPanelAlpha より小さく、inkRgb と、panelRgb を panelAlpha で黒の上に重ねた色のコントラスト比は minContrastOverBlack 以上。settings のパネルの背景は変えない" as const;

export const SPLIT_PANEL_RULE = "SPLIT_PANEL_IDS のパネルは、幅が narrowBelowPx 以上の時、一覧と詳細の 2 ペイン（目印 split-list・split-detail）で開く。枠は右 splitPanel.rightPx・下 splitPanel.bottomPx に置き、幅 min(splitPanel.maxWidthPx, 画面の幅 − 2 × splitPanel.rightPx)、高さ min(splitPanel.maxHeightPx, 画面の高さ − splitPanel.bottomPx − splitPanel.topClearancePx)。左ペインの幅は splitPanel.listWidthPx で、左右のペインはそれぞれ縦にスクロールする。item スタックはパネルの後ろに重なってよく、右下のボタンとは重ならない。左ペインの行を押すとその項目を選び、右ペインに詳細を出す。選んでいる項目は aria-pressed が true。選んでいない時と選んだ項目が一覧から消えた時は、一覧の先頭を選ぶ。一覧が空なら、右ペインは空の案内だけ。chat: 左はチャットの一覧（ホームを先頭、ホームの印つき）、右は選んだチャットの会話の履歴と、その下の送信のフォーム（目印 chat-pane-form。中に 1 行の入力 chat-pane-input と送信のボタン chat-pane-send）。送信は CHAT_BAR_RULE の送信と同じ決まり（前後の空白を除く・空は送らない・送っている間は押せない・成功で空にする・失敗で本文を残し UI_MESSAGES.chatSendFailed）で、送り先は右ペインのチャット。news: 左はニュースの一覧（タグと題）、右は詳細（目印 news-detail。題・タグ・publishedAt を日付と時刻にしたもの・summary・reactionText。null の欄は出さない）、反応のボタン（目印 news-react。news-reaction のセリフを要求する）、url が https の時だけ元の記事を開くボタン（目印 news-open-link。PlatformPort.openExternal で開く）。notices: 左は通知の一覧（種類と題）、右は詳細（目印 notice-detail。題・種類・本文・createdAt を日付と時刻にしたもの・item の番号）。幅が narrowBelowPx 未満の時、news と notices は一覧だけを出し、行を押すと同じシートの中で詳細に替え、詳細の先頭に一覧へ戻るボタン（目印 split-back）を置く。chat は、幅が narrowBelowPx 未満の時、これまでどおり一覧と履歴を縦に積み、送信のフォームを置かない。選んだ項目と、狭い幅で詳細を出しているかは、パネルを描き直しても保つ" as const;

export const WINDOW = { widthPx: 1280, heightPx: 800, minWidthPx: 480, minHeightPx: 560 } as const;

export const WINDOW_RULE = "ウィンドウは widthPx × heightPx で作り、利用者が minWidthPx × minHeightPx より小さくできないようにする。アプリは、作った後にウィンドウの位置と大きさを変えない" as const;

export const LAUNCHER_RULE = "右下の円形のボタン（目印 launcher-handle）を押すと、ボタンの真上に、項目の行（左にピル型のラベル、右に円形のアイコン）が並んだメニュー（目印 launcher-menu）が開く。行は上から、LAUNCHER_SECTIONS.local の見出し、LAUNCHER_PANEL_IDS の順の local の項目、LAUNCHER_SECTIONS.orca の見出し、LAUNCHER_PANEL_IDS の順の orca の項目。todo はメニューに置かない。開く時は、ボタンに近い行から順に staggerMs ずつ遅らせて、transform と opacity だけを slideMs で変える。メニューの背景は透明で、メニューの外の全面に薄い幕（目印 launcher-backdrop）を置く。幕のクリック、Esc、項目の選択、ボタンの再クリックで閉じる。閉じている間、メニューの中の要素は操作とフォーカスの対象にならない。開いた時は先頭の項目へ、閉じた時はボタンへフォーカスを移す。項目を選ぶとそのパネルを開く。パネルは、幅が narrowBelowPx 以上ならボタンのすぐ上にボタンと重ならずに幕なしで開き（SPLIT_PANEL_IDS のパネルは SPLIT_PANEL_RULE の 2 ペインの枠）、未満なら下部のチャット欄のすぐ上から出るシートとして幕（目印 panel-backdrop）つきで開く。未接続の間は、orca の見出しと項目を DOM に置かない。バッジは、ボタンにも項目のアイコンにも右上に置く。ボタンのバッジは未読の通知の件数（maxCount を超えたら overflowText）、通知の項目のバッジは点。件数が 0 の時と未接続の時は、どちらのバッジも DOM に置かない" as const;

export const TOP_BAR_RULE = "画面の最上部に 1 行（目印 top-bar）を置き、左から、時刻と日付のピル、Todo の丸いボタン（目印 todo-button）、読み上げの丸いボタン（目印 voice-toggle）、右端に天気のウィジェットを並べる。4 つは同じ高さで、行は折り返さない。高さは、幅が narrowBelowPx 以上で topBar.heightPx.regular、tightBelowPx 以上 narrowBelowPx 未満で compact、tightBelowPx 未満で tight。時刻と日付のピルと 2 つのボタンは隣り合わせで、ウィンドウの中央に寄せる。空きが足りない幅では左へ寄ってよいが、4 つは互いに重ならず、時刻は欠けない。読み上げのボタンは、aria-pressed が settings.voice.enabled、aria-label が ON の時 UI_MESSAGES.voiceToggleOn・OFF の時 voiceToggleOff で、ON と OFF で違うアイコンを出す。押すと voice.enabled を反転して保存し、OFF にした時は再生中と待ち行列のセリフを止める。日付は、幅が narrowBelowPx 以上で「2026年12月15日（火）」の形、未満で「12/15（火）」の形。吹き出しは、この行の下に bubbleGapPx 空けて置く。幅が狭いほど、日付の文字・Todo のボタン・天気のウィジェット・余白・吹き出しの文字を小さくし、時刻の文字を最後に小さくする。天気の再試行のボタンは、この行の中でウィジェットの左隣に置く。Todo のボタンを押すと todo のパネルを開き、開いている時に押すと閉じる。Todo のボタンと読み上げのボタンは、接続の状態によらず出す" as const;

export const CHAT_BAR_RULE = "接続中で、画面の幅が narrowBelowPx 未満の間は、画面の下端に、すりガラス調の入力欄（目印 chat-bar。中に、送り先を示すボタン chat-target、1 行の入力 chat-input、送信のボタン chat-send）を常に置く。未接続の間と、幅が narrowBelowPx 以上の間は DOM に置かない（幅 narrowBelowPx 以上での送信は SPLIT_PANEL_RULE のチャットの右ペインから行う）。幅が境目をまたいだら、その時に置くか外すかを決め直す。送り先は、利用者がチャットのパネルで選んだチャット。選んでいないか、選んだチャットが一覧から消えた時は、ホームチャット（isHome が true）。ホームチャットも無い時は一覧の先頭。チャットが 1 つも無い時は、入力と送信を押せなくし、UI_MESSAGES.chatNoDestination を入力欄の案内に出す。Enter（変換の確定の Enter を除く）か送信のボタンで、前後の空白を除いた本文を送る。空の本文は送らない。送っている間は入力と送信を押せなくする。成功したら入力を空にする。失敗したら本文を残し、UI_MESSAGES.chatSendFailed を吹き出しに出す。chat-target を押すとチャットのパネルを開く。チャットのパネルは SPLIT_PANEL_RULE のとおり。幅が narrowBelowPx 未満の時のチャットのパネルは、チャットの一覧（ホームチャットを先頭、ホームの印つき）と、選んだチャットの会話の履歴を出し、入力欄は置かない" as const;

export const BOTTOM_LAYOUT_RULE = "パネルを開いていない時、画面の下の部品（チャット欄・item スタック・右下のボタンとメニュー）は互いに重ならない。チャット欄は幅が narrowBelowPx 未満の時だけ置き（CHAT_BAR_RULE）、左 chatBar.narrowLeftPx・右 chatBar.narrowRightPx を空けて、右下のボタンと同じ行に並べる。item スタックはチャット欄のすぐ上（チャット欄が無い時は下端）に置く。幅が midBelowPx 以上なら中央、narrowBelowPx 以上 midBelowPx 未満なら左に寄せて、右端がパネルの左端より panel.clearancePx 以上左に収まる幅にする。narrowBelowPx 未満なら左右いっぱいに置き、スタックが在る時は、右下のボタンとメニューを、下端がスタックの上端より上になるまで（チャット欄の占める高さ + スタックの高さの分だけ）上へ逃がす。スタックが無い時は逃がさない。パネルのシート（narrowBelowPx 未満）は幕つきでチャット欄のすぐ上から出す。シートはチャット欄と重ならず、チャット欄はシートの幕より手前に置く。スタックと右下のボタンは、シートの幕の後ろに重なってよい。描画先の下端の空き（setBottomInset）は、チャット欄とスタックが占める高さの和" as const;

export const ORCA_ONLY_UI = ["launcher:tasks", "launcher:chat", "launcher:notices", "item-stack", "item-stack-toggle", "question-card", "chat-view", "orca-open-button", "chat-bar", "chat-pane-form", "todo-send"] as const;

export const FIXED_LINES = {
  "greet-morning": { text: "おはようございます。今日の予定から確認しましょうか？", expression: "happy" },
  "greet-day": { text: "おかえりなさい！予定とニュースをまとめておきました。", expression: "happy" },
  "greet-night": { text: "おつかれさまです。今日のログや予定を見てみますか？", expression: "happy" },
  "tap-1": { text: "はい、呼びましたか？いつでも手伝えますよ。", expression: "wink" },
  "tap-2": { text: "今日もいい調子ですね！いつでも声をかけてください。", expression: "starry" },
  "tap-3": { text: "もう、ついつんつんしすぎです。メニューも見てくださいね。", expression: "pout" },
  "open-tasks": { text: "いま動いているタスクの一覧です。", expression: "happy" },
  "open-news": { text: "新着ニュースをピックアップしました。気になる項目を押してみてください。", expression: "neutral" },
  "open-chat": { text: "チャットの履歴です。いつでもメッセージを送れます。", expression: "wink" },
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
  "open-todo": { template: "やることは残り{count}件です。", params: ["count"], expression: "neutral" },
  "news-reaction": { template: "「{title}」というニュースです。", params: ["title"], expression: "neutral" },
  "voice-test": { template: "音声のテストです。ちゃんと聞こえていますか？", params: [], expression: "happy" },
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

export const TTS_ENGINE_IDS = ["aivis", "irodori"] as const;
export type TtsEngineId = (typeof TTS_ENGINE_IDS)[number];

export const TTS_FAILURES = ["tts-engine-missing", "tts-start-timeout", "tts-http-error", "tts-timeout", "tts-text-too-long", "tts-worker-failed"] as const;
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

export const IRODORI_PLATFORMS = ["darwin-arm64", "win32-x64", "linux-x64"] as const;
export type IrodoriPlatform = (typeof IRODORI_PLATFORMS)[number];

export const ARCHIVE_KINDS = ["zip", "tar.gz"] as const;
export type ArchiveKind = (typeof ARCHIVE_KINDS)[number];

export type IrodoriRuntime = {
  readonly url: string;
  readonly sumsUrl: string;
  readonly asset: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly archive: ArchiveKind;
  readonly entries: readonly { readonly entry: string; readonly file: string }[];
  readonly executable: string;
};

export const IRODORI_RUNTIMES: Readonly<Record<IrodoriPlatform, IrodoriRuntime>> = {
  "darwin-arm64": {
    url: "https://github.com/nyosegawa/speech.cpp/releases/download/v0.18.1/speech-0.18.1-macos-arm64-metal.zip",
    sumsUrl: "https://github.com/nyosegawa/speech.cpp/releases/download/v0.18.1/SHA256SUMS",
    asset: "speech-0.18.1-macos-arm64-metal.zip",
    bytes: 6792229,
    sha256: "e423969b88718ee1b9cf63ed29e7fea4f69eb45fbf93d53aca0fd60eba660f96",
    archive: "zip",
    entries: [{ entry: "speech", file: "speech" }],
    executable: "speech",
  },
  "win32-x64": {
    url: "https://github.com/nyosegawa/speech.cpp/releases/download/v0.18.1/speech-0.18.1-windows-x64-vulkan.zip",
    sumsUrl: "https://github.com/nyosegawa/speech.cpp/releases/download/v0.18.1/SHA256SUMS",
    asset: "speech-0.18.1-windows-x64-vulkan.zip",
    bytes: 21032433,
    sha256: "aa4221da68a04693195ee534a5370d54c0a5564728d98b71d80e46a391bf3695",
    archive: "zip",
    entries: [
      { entry: "speech.exe", file: "speech.exe" },
      { entry: "speech.dll", file: "speech.dll" },
      { entry: "ggml.dll", file: "ggml.dll" },
      { entry: "ggml-base.dll", file: "ggml-base.dll" },
      { entry: "ggml-vulkan.dll", file: "ggml-vulkan.dll" },
      { entry: "ggml-cpu-alderlake.dll", file: "ggml-cpu-alderlake.dll" },
      { entry: "ggml-cpu-cannonlake.dll", file: "ggml-cpu-cannonlake.dll" },
      { entry: "ggml-cpu-cascadelake.dll", file: "ggml-cpu-cascadelake.dll" },
      { entry: "ggml-cpu-haswell.dll", file: "ggml-cpu-haswell.dll" },
      { entry: "ggml-cpu-icelake.dll", file: "ggml-cpu-icelake.dll" },
      { entry: "ggml-cpu-sandybridge.dll", file: "ggml-cpu-sandybridge.dll" },
      { entry: "ggml-cpu-skylakex.dll", file: "ggml-cpu-skylakex.dll" },
      { entry: "ggml-cpu-sse42.dll", file: "ggml-cpu-sse42.dll" },
      { entry: "ggml-cpu-x64.dll", file: "ggml-cpu-x64.dll" },
    ],
    executable: "speech.exe",
  },
  "linux-x64": {
    url: "https://github.com/nyosegawa/irodori-cpu/releases/download/v0.1.7/irodori-cpu-0.1.7-linux-x64.tar.gz",
    sumsUrl: "https://github.com/nyosegawa/irodori-cpu/releases/download/v0.1.7/SHA256SUMS",
    asset: "irodori-cpu-0.1.7-linux-x64.tar.gz",
    bytes: 994444,
    sha256: "edf5b7e482b5418febef9d350380153f8a1b48ac2f6c01405d2634bde5868169",
    archive: "tar.gz",
    entries: [{ entry: "irodori-cpu-0.1.7-linux-x64/irodori-cpu", file: "irodori-cpu" }],
    executable: "irodori-cpu",
  },
} as const;

export const IRODORI_MODEL = {
  url: "https://huggingface.co/sakasegawa/Irodori-TTS-v5-Small-MF-GGUF/resolve/6b7f6db8ff613a2c176af66abca74abef3164246/Irodori-TTS-1.3B-MF-v5-Q8_0.gguf",
  file: "Irodori-TTS-1.3B-MF-v5-Q8_0.gguf",
  bytes: 1647491296,
  sha256: "4f490910588f6ca63165a397c822f7435d438830bbcbb68b36682c96b163d507",
} as const;

export const IRODORI = {
  rootDir: "tts",
  runtimeDir: "runtime",
  modelDir: "models",
  partSuffix: ".part",
  darwinMinMajor: 24,
  allowedHosts: ["github.com", "release-assets.githubusercontent.com", "huggingface.co"],
  allowedHostSuffixes: [".hf.co"],
  maxRedirects: 5,
  maxRuntimeBytes: 67108864,
  maxSumsBytes: 65536,
  maxEntryBytes: 134217728,
  minFreeBytes: 2147483648,
  connectTimeoutMs: 30000,
  stallWindowMs: 60000,
  stallMinBytesPerSec: 1024,
  progressMinIntervalMs: 500,
  protocol: 4,
  sampleRate: 48000,
  readyTimeoutMs: 120000,
  silenceTimeoutMs: 30000,
  maxPcmBytes: 11520000,
  maxLineBytes: 4194304,
  voiceNone: "none",
  voiceName: "room",
  styleNone: 0,
  styleCustom: 1,
  workerEnv: { SPEECH_NO_UPDATE_CHECK: "1" },
  modelDirEnv: "SPEECH_MODEL_DIR",
  passEnvKeys: ["HOME", "PATH", "LANG", "USERPROFILE", "LOCALAPPDATA", "SystemRoot", "TEMP", "TMP", "XDG_CACHE_HOME"],
} as const;

export const TTS_INSTALL_PHASES = ["unsupported", "absent", "downloading-runtime", "downloading-model", "verifying", "ready", "failed"] as const;
export type TtsInstallPhase = (typeof TTS_INSTALL_PHASES)[number];

export const TTS_INSTALL_FAILURES = ["tts-install-unsupported", "tts-install-busy", "tts-install-network", "tts-install-forbidden-host", "tts-install-stalled", "tts-install-too-large", "tts-install-checksum", "tts-install-archive", "tts-install-disk", "tts-install-cancelled"] as const;
export type TtsInstallFailure = (typeof TTS_INSTALL_FAILURES)[number];

export type TtsInstalledPaths = { readonly executable: string; readonly modelPath: string };

export type TtsInstallStatus = {
  readonly phase: TtsInstallPhase;
  readonly receivedBytes: number;
  readonly totalBytes: number;
  readonly failure: TtsInstallFailure | null;
  readonly installedPaths: TtsInstalledPaths | null;
};

export type DownloadRequest = { readonly url: string; readonly destination: string; readonly maxBytes: number; readonly expectedBytes: number | null; readonly resume: boolean };

export interface GuardedDownloadPort {
  download(request: DownloadRequest, onProgress: (receivedBytes: number) => void, cancelled: () => boolean): Promise<Result<{ readonly bytes: number }, TtsInstallFailure>>;
}

export interface TtsInstallFiles {
  exists(path: string): Promise<boolean>;
  size(path: string): Promise<number | null>;
  sha256(path: string): Promise<string | null>;
  readText(path: string, maxBytes: number): Promise<string | null>;
  freeBytes(dir: string): Promise<number | null>;
  ensureDir(dir: string): Promise<boolean>;
  extract(archive: string, kind: ArchiveKind, entries: readonly { readonly entry: string; readonly file: string }[], targetDir: string, maxEntryBytes: number): Promise<Result<true, "tts-install-archive" | "tts-install-disk">>;
  markExecutable(path: string): Promise<boolean>;
  rename(from: string, to: string): Promise<boolean>;
  remove(path: string): Promise<boolean>;
}

export const IRODORI_INSTALL_RULE = "Irodori-TTS の実行ファイルとモデルはアプリに同梱せず、設定のパネルから <userData>/IRODORI.rootDir の下へ取得する。対応する機械は、process.platform - process.arch が IRODORI_PLATFORMS に在り、darwin では OS のカーネルのメジャー版（os.release の先頭の数）が darwinMinMajor 以上のもの。それ以外の状態は unsupported で、取得を始める操作は tts-install-unsupported。置き場: 実行ファイルは rootDir/runtimeDir/ の下に IRODORI_RUNTIMES の entries の file の名前で、モデルは rootDir/modelDir/IRODORI_MODEL.file。状態は、取得中でなければファイルから決める: 対応していて、entries の file がすべて在り、モデルのファイルが在って大きさが IRODORI_MODEL.bytes なら ready、そうでなければ absent（直前の取得が失敗していれば failed と、その失敗コード）。取得（tts:install-start）: 取得中なら tts-install-busy。rootDir の在るボリュームの空きが minFreeBytes 未満なら tts-install-disk。irodori のエンジンを止めてから進める。(1) downloading-runtime: IRODORI_RUNTIMES の sumsUrl を maxSumsBytes まで、url を maxRuntimeBytes まで取る。取った書庫の大きさが bytes と違うか、SHA-256 が sha256 と違うか、SHA256SUMS の中に「sha256 + 空白 2 つ + asset」の行が無ければ tts-install-checksum。書庫から entries の entry の名前のエントリだけを取り出して file の名前で書く。それ以外のエントリは読まない。entry が無い、エントリが通常のファイルでない（zip は、作成元が UNIX のエントリは UNIX のモードで判定し、それ以外のエントリは名前が / で終わらなければ通常のファイルとする。tar は typeflag が 0 か空のもの）、展開した大きさが maxEntryBytes を超える、書庫として読めない、のどれかなら tts-install-archive。executable に実行の許可を付ける。取り出しは一時のフォルダへ行い、すべて済んでから、前の runtimeDir を消して置き換える。(2) downloading-model: IRODORI_MODEL.url を、file + partSuffix へ取る。途中のファイルの大きさが bytes と同じなら、取得を飛ばして (3) へ進む。bytes を超えていれば、消して先頭から取る。bytes 未満なら、その大きさから Range で続きを取り、サーバーが続きを返さなければ先頭から取り直す。受け取った量が bytes を超えたら tts-install-too-large。(3) verifying: 大きさが bytes と違うか SHA-256 が sha256 と違えば、途中のファイルを消して tts-install-checksum。合えば partSuffix を外した名前へ置き換えて ready。通信の決まり（GuardedDownloadPort）: https だけ。宛先のホストは allowedHosts のどれかと一致するか、allowedHostSuffixes のどれかで終わる。リダイレクトは自動で追わず、Location の宛先を同じ決まりで確かめて maxRedirects 回まで追う。決まりに合わない宛先は tts-install-forbidden-host。connectTimeoutMs の間に応答が始まらない、HTTP が 200 でも 206 でもない、接続が切れた、のどれかなら tts-install-network。stallWindowMs の間の平均が stallMinBytesPerSec 未満なら tts-install-stalled。上限を超えたら tts-install-too-large。書き込めなければ tts-install-disk。取り消し（tts:install-cancel）: 取得を止めて tts-install-cancelled。モデルの途中のファイルは残し、次の取得で続きから取る。削除（tts:install-remove）: 取得中なら tts-install-busy。エンジンを止めてから、runtimeDir と modelDir を消して absent。消すのは rootDir の下だけ。状態が変わるたび、取得中は progressMinIntervalMs に 1 回まで、tts:install-changed で renderer へ知らせる。receivedBytes と totalBytes は、いまの段（実行ファイルかモデル）の受け取った量と全体の量" as const;

export type IrodoriLaunch = { readonly executable: string; readonly modelPath: string; readonly voiceFilePath: string; readonly modelDir: string };

export type IrodoriWorkerMessage =
  | { readonly type: "ready"; readonly protocol: number; readonly sampleRate: number }
  | { readonly type: "fatal"; readonly code: string }
  | { readonly type: "chunk"; readonly id: string; readonly seq: number; readonly pcm: Uint8Array }
  | { readonly type: "progress"; readonly id: string }
  | { readonly type: "end"; readonly id: string; readonly samples: number }
  | { readonly type: "error"; readonly id: string; readonly code: string }
  | { readonly type: "other" };

export const IRODORI_WORKER_RULE = "Irodori-TTS のエンジン（TtsEnginePort の id が irodori）は、speech worker と irodori-cpu worker の両方に共通する部分だけを使う。起動: 実行ファイルは、設定の voice.irodori.binaryPath が空でなければその値、空なら取得した executable。モデルは、voice.irodori.modelPath が空でなければその値、空なら取得したモデルのファイル。どちらかが絶対パスでないか、ファイルが無ければ tts-engine-missing。引数は worker・モデルの絶対パス、voice.irodori.voiceFilePath が空でなければ続けて --add-voice・voiceName + = + そのパス。シェルを通さない。環境変数は、passEnvKeys の名前のもの・workerEnv・modelDirEnv = <userData>/rootDir/modelDir だけ。標準出力は 1 行が 1 つの JSON。行が maxLineBytes を超えるか、JSON のオブジェクトとして読めなければ、エンジンを終了させて tts-worker-failed。type が ready の行で、protocol が IRODORI.protocol、model.sample_rate が sampleRate なら使える状態（health が true）になる。fatal の行・protocol か sample_rate の不一致・プロセスの終了は使えない状態で、待っている合成は tts-worker-failed。起動待ちの間にこれらが起きたら、readyTimeoutMs を待たずに、起動を tts-worker-failed で終える。起動から readyTimeoutMs の間に使える状態にならなければ tts-start-timeout。合成: 1 度に 1 件。{type: synthesize, id, text, voice} の 1 行を標準入力へ書く。id は要求ごとに違う文字列。voice は、speakerStyleId が styleCustom なら voiceName、それ以外は voiceNone。同じ id の chunk の pcm（base64 の 16 bit リトルエンディアン・モノラル）を seq の順につなぐ。seq が 0 からの連番でないか、合計が maxPcmBytes を超えたら tts-worker-failed。end の行で、つないだ PCM の前に sampleRate・16 bit・モノラルの WAVE ヘッダを付けて返す（timeline は null）。PCM が 0 バイトか、end の samples × 2 が PCM のバイト数と違えば tts-worker-failed。error の行は tts-worker-failed。その要求の最後の行（progress を含む）から silenceTimeoutMs の間に次の行が来なければ、エンジンを終了させて tts-timeout。cancel は送らない。知らない type の行は読み飛ばす。listStyleIds は、voiceFilePath が空でなければ styleCustom と styleNone、空なら styleNone だけ。エンジンの起動と停止は、AivisSpeech と同じ決まり（必要な時に起動、最後の利用から TTS.idleShutdownMs で停止、終了時に停止）。標準エラーと本文をログに書かない" as const;

export const TTS_ENGINE_RULE = "音声のエンジンは、設定の voice.engine（TTS_ENGINE_IDS）で選ぶ。aivis はこれまでどおり。irodori は IRODORI_WORKER_RULE。選んだエンジンが使えない時（未導入、起動の失敗、合成の失敗）は、voiceStatus が unavailable で、音声なしで口をテキストに合わせて動かす。irodori の話者は、voice.irodori.voiceFilePath が空でなければ IRODORI.styleCustom、空なら styleNone で、voice.speakerStyleId を使わない。事前生成した音声（manifest）は、manifest の engine が選んだエンジンと同じ時だけ使う。合成した定型セリフのキャッシュの鍵は、aivis は 話者の番号 + : + 本文、irodori は irodori: + （モデルのパス + 改行 + 声のファイルのパス）の SHA-256 + : + 本文（パスは、設定が空なら空文字）。設定の voice.engine・voice.irodori が変わったら、irodori のエンジンを止める。設定のパネルの音声のタブは、読み上げを使う・音量・エンジンのプルダウン（目印 tts-engine-select）・試し聞き（目印 tts-test と tts-test-status）を常に出し、選んだエンジンの欄だけを出す（aivis は話者スタイルとエンジンのパス、irodori は導入の欄（目印 tts-install）と、声のファイル・実行ファイル・モデルのパスの入力（目印 irodori-voice-path・irodori-binary-path・irodori-model-path））。導入の欄は、Irodori-TTS の状態（目印 tts-install-status。TTS_PHASE_MESSAGES の文）、取得のボタン（目印 tts-install-start。absent と failed の時だけ）、進み具合（目印 tts-install-progress。取得中だけ。百分率と、受け取った量 / 全体の量を MB で）、取り消しのボタン（目印 tts-install-cancel。取得中だけ）、削除のボタン（目印 tts-install-remove。ready と failed の時だけ。1 度目に押すと文が UI_MESSAGES.ttsRemoveConfirm に変わり、もう 1 度押すと消す。トークンの再発行と同じ 2 度押しの確かめ）、利用の条件（目印 tts-ethics。UI_MESSAGES.ttsEthics と ttsLicense を導入の状態によらず出す）を持つ。取得のボタンは、同意のチェック（目印 tts-consent）を入れるまで押せない。unsupported の時は UI_MESSAGES.ttsUnsupported を出し、取得のボタンを置かない。失敗は、TTS_FAILURE_MESSAGES の、失敗コードに当たる文を状態に出す" as const;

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

export type TodoItem = { readonly id: string; readonly title: string; readonly memo: string; readonly done: boolean; readonly createdAt: string; readonly sentAt: string | null };

export const TODO_SEND = { prefix: "Todo: ", memoSeparator: "\n" } as const;

export const TODO_RULE = "Todo は、題（1 文字以上）と任意のメモを持ち、日付と時刻を持たない。足した順に並べ、完了の印を切り替えられ、消せる。接続中は、行ごとに「Orca ホームチャットへ送る」のボタン（目印 todo-send）を出す。未接続の間は DOM に置かない。押すと、TODO_SEND.prefix + 題（メモが空でなければ、続けて TODO_SEND.memoSeparator + メモ）を本文として、ホームチャットへ送る。成功したら、その Todo の sentAt に送った時刻を入れ、行に UI_MESSAGES.todoSent を出す。送り済みの Todo も送り直せて、sentAt は最後に送った時刻になる。ホームチャットが無い時は orca-no-destination で、Todo を変えない。失敗した時は UI_MESSAGES.todoSendFailed を吹き出しに出す" as const;

export type Settings = {
  readonly voice: { readonly enabled: boolean; readonly volume: number; readonly engine: TtsEngineId; readonly enginePath: string; readonly speakerStyleId: number | null; readonly irodori: { readonly binaryPath: string; readonly modelPath: string; readonly voiceFilePath: string } };
  readonly weather: { readonly latitude: number; readonly longitude: number; readonly cityLabel: string };
  readonly news: { readonly feedUrls: readonly string[] };
  readonly mcp: { readonly enabled: boolean; readonly port: number };
  readonly orca: { readonly appPath: string; readonly botName: string };
  readonly display: { readonly framing: FramingPreference; readonly model: ModelRef };
};

export const DEFAULT_SETTINGS: Settings = {
  voice: { enabled: true, volume: 0.8, engine: "aivis", enginePath: TTS.defaultEnginePath, speakerStyleId: null, irodori: { binaryPath: "", modelPath: "", voiceFilePath: "" } },
  weather: { latitude: 35.68, longitude: 139.76, cityLabel: "東京" },
  news: { feedUrls: [] },
  mcp: { enabled: false, port: 47821 },
  orca: { appPath: "/Applications/Orca.app", botName: "" },
  display: { framing: "auto", model: DEFAULT_MODEL },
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

export const OUTBOX_KINDS = ["answer", "message"] as const;
export type OutboxKind = (typeof OUTBOX_KINDS)[number];
export const OUTBOX_STATES = ["queued", "pulled", "acked"] as const;
export type OutboxState = (typeof OUTBOX_STATES)[number];
export type OutboxEntry =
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

export const ORCA_LINK_RULE = "接続中は、次のどちらかが成り立つ間。(1) MCP サーバーが listening で、認証を通った最後の MCP 呼び出しからの経過が ttlMs 以内。認証を通った呼び出しはどのツールでも経過を 0 に戻す。(2) Orca の CLI の最後の同期が成功した（ORCA_CLI_RULE）。どちらも成り立たない間は未接続" as const;

export const ORCA_CLI = {
  binRelativePath: "Contents/Resources/bin/orca",
  envKeys: ["HOME", "PATH", "LANG", "ORCA_ENVIRONMENT", "ORCA_PAIRING_CODE"],
  commandTimeoutMs: 10000,
  maxStdoutBytes: 4194304,
  readLimit: 100,
  visibleIntervalMs: 15000,
  hiddenIntervalMs: 60000,
  slowEvery: 4,
  replyPollMs: 3000,
  replyPollMaxMs: 180000,
  questionIdPrefix: "cli:",
  sessionIdPrefix: "orca_session_id:",
} as const;

export const ORCA_CLI_FAILURES = ["orca-cli-missing", "orca-cli-timeout", "orca-cli-failed", "orca-cli-bad-output", "orca-cli-too-large"] as const;
export type OrcaCliFailure = (typeof ORCA_CLI_FAILURES)[number];

export type OrcaCliBot = { readonly name: string; readonly paused: boolean };
export type OrcaCliChat = { readonly id: string; readonly title: string | null; readonly lastActivityAt: number; readonly lastAsked: string | null; readonly lastSaid: string | null; readonly home: boolean; readonly closed: boolean };
export type OrcaCliReply = { readonly label: string; readonly recommended: boolean };
export type OrcaCliDecision = { readonly question: string; readonly replies: readonly OrcaCliReply[] };
export type OrcaCliQuestion = { readonly eventId: string; readonly text: string; readonly gist: string; readonly decisions: readonly OrcaCliDecision[] };
export type OrcaCliItem = { readonly number: number; readonly title: string; readonly description: string | null; readonly doneMeans: string | null; readonly status: string; readonly chatId: string | null; readonly question: OrcaCliQuestion | null; readonly updatedAt: number };
export type OrcaCliWork = { readonly id: string; readonly title: string; readonly agent: string | null; readonly state: string; readonly startedAt: number };
export type OrcaCliAgent = { readonly orcaSessionId: string; readonly kind: string; readonly state: string };
export type OrcaCliEntry = { readonly role: "user" | "assistant"; readonly text: string };
export type OrcaCliTranscript = { readonly state: string | null; readonly entries: readonly OrcaCliEntry[] };

export interface OrcaCliPort {
  listBots(): Promise<Result<readonly OrcaCliBot[], OrcaCliFailure>>;
  listChats(bot: string): Promise<Result<readonly OrcaCliChat[], OrcaCliFailure>>;
  listItems(bot: string): Promise<Result<readonly OrcaCliItem[], OrcaCliFailure>>;
  listWork(bot: string): Promise<Result<readonly OrcaCliWork[], OrcaCliFailure>>;
  listAgents(): Promise<Result<readonly OrcaCliAgent[], OrcaCliFailure>>;
  readChat(chatId: string, limit: number): Promise<Result<OrcaCliTranscript, OrcaCliFailure>>;
  sendChat(chatId: string, text: string): Promise<Result<true, OrcaCliFailure>>;
}

export const ORCA_CLI_COMMANDS = {
  listBots: ["bot", "list", "--json"],
  listChats: ["bot", "chats", "--bot={bot}", "--json"],
  listItems: ["bot", "item", "list", "--bot={bot}", "--json"],
  listWork: ["bot", "work", "list", "--bot={bot}", "--json"],
  listAgents: ["agent", "list", "--json"],
  readChat: ["agent", "read", "{session}", "--limit", "{limit}", "--json"],
  sendChat: ["agent", "send", "{session}", "--text={text}", "--json"],
} as const;

export const ORCA_CLI_ADAPTER_RULE = "CLI の実行ファイルは、中継サーバーの設定 RelayConfig.orcaCliPath が null でなければその値、null なら設定の orca.appPath + / + ORCA_CLI.binRelativePath。ORCA_ENVIRONMENT と ORCA_PAIRING_CODE は、中継サーバーの環境変数に在る時だけ子プロセスへ渡し、値をログに書かない。ファイルが無ければ orca-cli-missing。シェルを通さず、ORCA_CLI_COMMANDS の引数の並び（{bot} はボットの名前、{session} は ORCA_CLI.sessionIdPrefix + チャットの id、{limit} は件数、{text} は本文）で実行する。ボットの名前と本文は、--bot= と --text= に続けた 1 つの引数で渡す（-- で始まる値を、CLI がフラグとして読まない形）。子プロセスに渡す環境変数は、ORCA_CLI.envKeys の名前のものだけ。commandTimeoutMs を過ぎたら止めて orca-cli-timeout。標準出力が maxStdoutBytes を超えたら止めて orca-cli-too-large。終了コードが 0 でないか、標準出力の JSON の ok が true でなければ orca-cli-failed。JSON として読めないか、使う欄の型が合わなければ orca-cli-bad-output。使う欄は次のとおりで、ほかの欄は読まない。listBots は result.bots[] の name・paused。listChats は result.chats[] の id・title・lastActivityAt・lastAsked・lastSaid・home・closed。listItems は result.items[] の number・title・description・doneMeans・status・chat.id・question（eventId・text・gist・decisions[] の question と replies[] の label・recommended。decisions の鍵が無ければ空）・updatedAt。listWork は result.items[] の id・title・agent・state・startedAt。listAgents は result.agents[] の orcaSessionId・kind・state。readChat は result.state と、result.entries[] のうち kind が message で role が user か assistant のものの role・text（並びは古い順のまま）。sendChat は result.status が accepted なら成功。標準出力と本文をログに書かない" as const;

export type OrcaMirror = {
  readonly items: readonly OrcaItem[];
  readonly questions: readonly OrcaQuestion[];
  readonly tasks: readonly OrcaTask[] | null;
  readonly chats: readonly OrcaChat[] | null;
  readonly transcripts: readonly { readonly chatId: string; readonly messages: readonly ChatMessage[] }[];
};

export const ORCA_CLI_WORK_STATES: Readonly<Record<string, TaskState>> = { completed: "succeeded", succeeded: "succeeded", failed: "failed", stopped: "stopped", canceled: "stopped", cancelled: "stopped", abandoned: "stopped" } as const;

export const ORCA_MIRROR_RULE = "CLI の応答から同期の写し（OrcaMirror）を作る規則。文字列の欄は FIELD_LIMIT_RULE の切り方で上限に収める。時刻（ミリ秒の数値）は ISO 8601 の文字列にする。item: status の _ を - に替えた値が OPEN_ITEM_STATUSES に在るものだけを取り、description と doneMeans の null は空文字、chatId は chat.id、updatedAt は updatedAt。新しい順に STORE_LIMITS.items 件まで。質問: 取った item の question ごとに作る。decisions が 1 件以上なら decision ごとに 1 件（id は questionIdPrefix + item の番号 + : + eventId + : + decision の添字、text は decision の question。先頭の decision だけ、gist が空でなければ gist + 改行 2 つを前に付ける。options は replies の label（detail は null）を STORE_LIMITS.questionOptions 件まで、recommended は recommended が true の最初の添字（options に入らなければ null））。decisions が 0 件なら 1 件（id は questionIdPrefix + 番号 + : + eventId + :0、text は gist が空でなければ gist、空なら text、options は空）。どの質問も itemNumber は item の番号、multi は false、allowFreeText は true、askedAt は item の updatedAt、answered は false。タスク: listWork の id・title・agent、state は ORCA_CLI_WORK_STATES で引き、表に無ければ running、itemNumber は null、updatedAt は startedAt。新しい順に STORE_LIMITS.tasks 件まで。チャット: closed が false のものを、ホーム（home が true の最初の 1 件だけを isHome にする）を先頭、残りを lastActivityAt の新しい順に STORE_LIMITS.chats 件まで。title の null は UI_MESSAGES.chatUntitled、summary は lastSaid（null なら lastAsked）、state は、listAgents に同じ orcaSessionId で kind が chat・state が working のものが在れば active、無ければ idle。会話: readChat の entries の末尾 STORE_LIMITS.messagesPerChat 件を、role が user なら user、assistant なら bot、id は questionIdPrefix + チャットの id + : + 写しの中の添字、at は空文字にする" as const;

export const ORCA_CLI_RULE = "main は、起動した時と、その後は一定の間隔で、CLI の同期を 1 回ずつ直列に行う。間隔は、在席が hidden でなければ visibleIntervalMs、hidden なら hiddenIntervalMs。在席が hidden から戻ったら、直ちに 1 回同期する。同期の手順: (1) 初回と slowEvery 回に 1 回は、listBots・listChats・listWork・listAgents を読む（遅い読み）。対象のボットは、設定の orca.botName が空でなければその名前、空なら listBots の先頭。listBots が失敗するか、対象のボットが一覧に無ければ、同期は失敗。(2) 毎回、listItems を読む。失敗なら同期は失敗。(3) 毎回、ホームチャットと、画面が見ているチャット（orca:watch-chat で受けた id。null なら無し）の readChat を、在席が hidden でない時だけ読む。readChat の失敗は、そのチャットの会話を前のままにするだけで、同期の失敗にしない。(4) ORCA_MIRROR_RULE で写しを作り、store の orca.mirror で反映する（遅い読みをしなかった回は tasks と chats を null にする）。orca.mirror が失敗を返した回は、同期の失敗。同期が成功したら CLI の接続を成功にし、失敗したら失敗にする。設定の orca.appPath か orca.botName が変わったら、次の同期を遅い読みにして直ちに行う。反映の後、前の保存データに無かった未回答の CLI の質問ごとに、質問のセリフ（question-asked）と注意の通知（needs-you）を出す。会話を読んだチャットごとに、前の保存データにそのチャットの会話が 1 件以上あり、末尾のメッセージが bot で、末尾の本文か件数が前と違えば、返事のセリフ（chat-replied）を出す。CLI で本文を送った後は、送ったチャットを replyPollMs ごとに readChat で読み直して反映し、readChat の state が working でなくなり末尾が bot になった時か、送ってから replyPollMaxMs を過ぎた時にやめる" as const;

export const ORCA_SOURCE_RULE = "orca.mirror の反映: items は写しの items。tasks と chats は、写しが null でなければ写しの値、null なら前のまま。questions は、前の questions のうち id が questionIdPrefix で始まらないもの（MCP の ask_question が出した質問。itemNumber が null のものを含む）をそのまま残し、その後ろに写しの questions を、全体で STORE_LIMITS.questions 件に収まるだけ足す。写しの質問と同じ id の質問が前に在り、その answered が true なら、answered を true のまま引き継ぐ。messages は、反映した後の chats に無い chatId のものを取り除き、写しの transcripts のうち、反映した後の chats に在るチャットの分だけを、写しの messages で置き換える（chats に無いチャットの transcripts は捨てる）。反映の結果が前の orca と同じ内容なら、保存データを変えず、保存も通知もしない。CLI の同期が成功している間も、MCP のツールはこれまでどおり受け付ける。sync_items・upsert_item・close_item・sync_tasks・upsert_task・sync_chats・post_chat_message が書いた値は、次の同期の反映で写しの値に置き換わる。add_news・upsert_schedule・notify・speak・ask_question・cancel_question・pull_outbox・ack_outbox は同期の影響を受けない。ask_question は、questionIdPrefix で始まる id を store-invalid-input で断る" as const;

export const ORCA_SEND_FAILURES = ["orca-unavailable", "orca-no-destination", "orca-send-failed"] as const;
export type OrcaSendFailure = (typeof ORCA_SEND_FAILURES)[number];

export const ORCA_ANSWER_TEXT = { header: "item #{number} への回答です。", standaloneHeader: "質問への回答です。", choice: "「{question}」→ {labels}", freeText: "補足: {text}", labelSeparator: "、", lineSeparator: "\n" } as const;

export const ORCA_SEND_RULE = "画面からの送信（チャット欄・Todo・質問への回答）は main が経路を選ぶ。チャット欄と Todo: CLI の接続が成功していれば、OrcaCliPort.sendChat で送る（失敗は orca-send-failed）。CLI が成功しておらず MCP が接続中なら、回収キューへ message のエントリを積み、会話に user のメッセージを足す（outbox.chat）。どちらでもなければ orca-unavailable。送り先のチャットが保存データの chats に無ければ orca-no-destination。質問への回答: 質問が無ければ store-not-found、回答済みなら store-conflict、QUESTION_RULE に反すれば store-invalid-input。id が questionIdPrefix で始まる質問は、CLI の接続が成功していなければ orca-unavailable。成功していれば、送り先を、質問の item の chatId（item が無いか chatId が null ならホームチャット。それも無ければ orca-no-destination）にして、ORCA_ANSWER_TEXT で作った本文を sendChat で送り、成功したら質問を回答済みにする（question.mark-answered）。本文は、header（item の番号が null なら standaloneHeader）、選択が 1 件以上なら choice（{question} は質問の text の最後の行、{labels} は選んだ label を labelSeparator でつないだもの）、自由入力が在れば freeText を、lineSeparator でつなぐ。それ以外の質問は、これまでどおり回収キューへ answer のエントリを積む（outbox.answer）。回収キューのエントリは、MCP の pull_outbox と ack_outbox だけが進める" as const;

export type StoreData = {
  readonly version: 1;
  readonly schedule: readonly ScheduleItem[];
  readonly news: readonly NewsItem[];
  readonly todos: readonly TodoItem[];
  readonly settings: Settings;
  readonly orca: OrcaData;
};

export const EMPTY_STORE: StoreData = {
  version: 1,
  schedule: [],
  news: [],
  todos: [],
  settings: DEFAULT_SETTINGS,
  orca: EMPTY_ORCA,
} as const;

export const LEGACY_STORE_KEYS = ["login", "requests"] as const;

export const STORE_COMPAT_RULE = "store.json を読む時は、型ガードの前に次を当てる。(1) 最上位の LEGACY_STORE_KEYS の鍵を取り除く。(2) settings がオブジェクトで display の鍵を持たなければ、DEFAULT_SETTINGS.display を足す。(3) 最上位に todos の鍵が無ければ、空の配列を足す。(4) settings.orca がオブジェクトで botName の鍵を持たなければ、DEFAULT_SETTINGS.orca.botName を足す。(5) orca.outbox が配列なら、kind が request のエントリを取り除く。(6) settings.voice がオブジェクトで irodori の鍵を持たなければ、DEFAULT_SETTINGS.voice.irodori を足す。(7) settings.display がオブジェクトで model の鍵を持たなければ、DEFAULT_SETTINGS.display.model を足す（(2) で足した display は、すでに model を持つ）。当てた後の値が型ガードを通れば採用し、次の保存からはその形で書く。通らなければ、これまでどおり破損として退避する。version は 1 のまま" as const;


export const STORE_LIMITS = {
  schedule: 200,
  news: 50,
  todos: 200,
  items: 100,
  tasks: 100,
  notices: 100,
  questions: 50,
  questionOptions: 8,
  chats: 50,
  messagesPerChat: 50,
  outbox: 200,
  feedUrls: 5,
} as const;

export const STORE_FAILURES = ["store-invalid-input", "store-not-found", "store-limit-exceeded", "store-conflict", "store-io"] as const;
export type StoreFailure = (typeof STORE_FAILURES)[number];

export type RssNewsInput = { readonly title: string; readonly url: string; readonly publishedAt: string; readonly tag: string };

export type StoreMutation =
  | { readonly op: "schedule.add"; readonly date: string; readonly time: string; readonly title: string; readonly category: string }
  | { readonly op: "schedule.toggle"; readonly id: string }
  | { readonly op: "schedule.delete"; readonly id: string }
  | { readonly op: "todo.add"; readonly title: string; readonly memo: string }
  | { readonly op: "todo.toggle"; readonly id: string }
  | { readonly op: "todo.delete"; readonly id: string }
  | { readonly op: "notice.read"; readonly id: string }
  | { readonly op: "notice.read-all" }
  | { readonly op: "news.ingest-rss"; readonly items: readonly RssNewsInput[] }
  | { readonly op: "settings.update"; readonly settings: Settings };

export type StoreInternalOp =
  | { readonly op: "outbox.chat"; readonly chatId: string; readonly text: string }
  | { readonly op: "outbox.answer"; readonly questionId: string; readonly selected: readonly number[]; readonly freeText: string | null }
  | { readonly op: "question.mark-answered"; readonly questionId: string }
  | { readonly op: "todo.mark-sent"; readonly id: string }
  | { readonly op: "orca.mirror"; readonly mirror: OrcaMirror };

export const STORE_OP_RULE = "StoreMutation は画面から IPC（store:mutate）で受ける操作で、StoreInternalOp は main の中だけで使う操作。IPC の型ガードは StoreInternalOp の op を通さない。todo.add は題が空（前後の空白を除いて 0 文字）なら store-invalid-input。todo.toggle・todo.delete・todo.mark-sent は、id の Todo が無ければ store-not-found。outbox.chat は、chatId が chats に無ければ store-not-found。outbox.answer は、質問が無ければ store-not-found、QUESTION_RULE に反すれば store-invalid-input、回答済みなら store-conflict。question.mark-answered は、質問が無ければ store-not-found、回答済みなら store-conflict。orca.mirror は ORCA_SOURCE_RULE" as const;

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

export const WEATHER_WIDGET_RULE = "最上部の行（TOP_BAR_RULE）の右端に天気のウィジェット（目印 weather-widget）を常に置く。loading は取得中の表示、ready は天気のアイコン・気温（°C）・天気の状態・都市名、failed は UI_MESSAGES.weatherFailedShort と、ウィジェットの左隣の再試行のボタン（目印 weather-retry）。幅が compactBelowPx 未満では、ready の表示をアイコンと気温だけにする。renderer は、在席が hidden でなくページが見えている間だけ天気を取る: 見えるようになった時に、値が無いか fetchedAt から WEATHER.cacheMs を過ぎていれば取り、取得できたら、返った値の fetchedAt + WEATHER.cacheMs + expiryMarginMs の時刻（すでに過ぎていれば expiryMarginMs 後）に取り直す予約を置く。失敗の後は、見えている間 failureRetryMs ごとに取り直す。hidden の間とページが見えない間は取らず、予約も持たない。保存データの settings.weather が前と変わったら、見えていれば直ちに loading にして取り直し、見えていなければ値を捨てる。ウィジェットを押すと、直下に詳細（目印 weather-popover）を開閉する。詳細は、都市名・天気の状態・気温・湿度・WEATHER.hourlyHours の時間ごとの予報（時・アイコン・気温・降水確率）・取得した時刻・更新のボタン（目印 weather-refresh。refresh を true にして取る。取得中は押せない）。詳細を開いた時、状態が ready か failed なら weather-open のセリフを要求する。詳細は、外側のクリック、Esc、メニューかパネルを開いた時に閉じる" as const;

export type Prefecture = { readonly code: string; readonly name: string; readonly capital: string; readonly latitude: number; readonly longitude: number };

export const PREFECTURES: readonly Prefecture[] = [
  { code: "01", name: "北海道", capital: "札幌市", latitude: 43.0642, longitude: 141.3469 },
  { code: "02", name: "青森県", capital: "青森市", latitude: 40.8244, longitude: 140.74 },
  { code: "03", name: "岩手県", capital: "盛岡市", latitude: 39.7036, longitude: 141.1527 },
  { code: "04", name: "宮城県", capital: "仙台市", latitude: 38.2688, longitude: 140.8721 },
  { code: "05", name: "秋田県", capital: "秋田市", latitude: 39.7186, longitude: 140.1024 },
  { code: "06", name: "山形県", capital: "山形市", latitude: 38.2404, longitude: 140.3633 },
  { code: "07", name: "福島県", capital: "福島市", latitude: 37.7503, longitude: 140.4676 },
  { code: "08", name: "茨城県", capital: "水戸市", latitude: 36.3418, longitude: 140.4468 },
  { code: "09", name: "栃木県", capital: "宇都宮市", latitude: 36.5658, longitude: 139.8836 },
  { code: "10", name: "群馬県", capital: "前橋市", latitude: 36.3911, longitude: 139.0608 },
  { code: "11", name: "埼玉県", capital: "さいたま市", latitude: 35.8569, longitude: 139.6489 },
  { code: "12", name: "千葉県", capital: "千葉市", latitude: 35.6047, longitude: 140.1233 },
  { code: "13", name: "東京都", capital: "新宿区", latitude: 35.6895, longitude: 139.6917 },
  { code: "14", name: "神奈川県", capital: "横浜市", latitude: 35.4478, longitude: 139.6425 },
  { code: "15", name: "新潟県", capital: "新潟市", latitude: 37.9026, longitude: 139.0236 },
  { code: "16", name: "富山県", capital: "富山市", latitude: 36.6953, longitude: 137.2113 },
  { code: "17", name: "石川県", capital: "金沢市", latitude: 36.5947, longitude: 136.6256 },
  { code: "18", name: "福井県", capital: "福井市", latitude: 36.0652, longitude: 136.2216 },
  { code: "19", name: "山梨県", capital: "甲府市", latitude: 35.6642, longitude: 138.5684 },
  { code: "20", name: "長野県", capital: "長野市", latitude: 36.6513, longitude: 138.181 },
  { code: "21", name: "岐阜県", capital: "岐阜市", latitude: 35.3912, longitude: 136.7223 },
  { code: "22", name: "静岡県", capital: "静岡市", latitude: 34.9769, longitude: 138.3831 },
  { code: "23", name: "愛知県", capital: "名古屋市", latitude: 35.1802, longitude: 136.9066 },
  { code: "24", name: "三重県", capital: "津市", latitude: 34.7303, longitude: 136.5086 },
  { code: "25", name: "滋賀県", capital: "大津市", latitude: 35.0045, longitude: 135.8686 },
  { code: "26", name: "京都府", capital: "京都市", latitude: 35.0214, longitude: 135.7556 },
  { code: "27", name: "大阪府", capital: "大阪市", latitude: 34.6863, longitude: 135.52 },
  { code: "28", name: "兵庫県", capital: "神戸市", latitude: 34.6913, longitude: 135.183 },
  { code: "29", name: "奈良県", capital: "奈良市", latitude: 34.6851, longitude: 135.8329 },
  { code: "30", name: "和歌山県", capital: "和歌山市", latitude: 34.226, longitude: 135.1675 },
  { code: "31", name: "鳥取県", capital: "鳥取市", latitude: 35.5039, longitude: 134.2377 },
  { code: "32", name: "島根県", capital: "松江市", latitude: 35.4723, longitude: 133.0505 },
  { code: "33", name: "岡山県", capital: "岡山市", latitude: 34.6618, longitude: 133.9344 },
  { code: "34", name: "広島県", capital: "広島市", latitude: 34.3966, longitude: 132.4596 },
  { code: "35", name: "山口県", capital: "山口市", latitude: 34.1859, longitude: 131.4714 },
  { code: "36", name: "徳島県", capital: "徳島市", latitude: 34.0658, longitude: 134.5593 },
  { code: "37", name: "香川県", capital: "高松市", latitude: 34.3401, longitude: 134.0434 },
  { code: "38", name: "愛媛県", capital: "松山市", latitude: 33.8416, longitude: 132.7657 },
  { code: "39", name: "高知県", capital: "高知市", latitude: 33.5597, longitude: 133.5311 },
  { code: "40", name: "福岡県", capital: "福岡市", latitude: 33.6064, longitude: 130.4181 },
  { code: "41", name: "佐賀県", capital: "佐賀市", latitude: 33.2494, longitude: 130.2988 },
  { code: "42", name: "長崎県", capital: "長崎市", latitude: 32.7448, longitude: 129.8737 },
  { code: "43", name: "熊本県", capital: "熊本市", latitude: 32.7898, longitude: 130.7417 },
  { code: "44", name: "大分県", capital: "大分市", latitude: 33.2382, longitude: 131.6126 },
  { code: "45", name: "宮崎県", capital: "宮崎市", latitude: 31.9111, longitude: 131.4239 },
  { code: "46", name: "鹿児島県", capital: "鹿児島市", latitude: 31.5602, longitude: 130.5581 },
  { code: "47", name: "沖縄県", capital: "那覇市", latitude: 26.2124, longitude: 127.6809 },
] as const;

export const POSTAL = {
  endpoint: "https://geoapi.heartrails.com/api/json",
  method: "searchByPostal",
  timeoutMs: 5000,
  maxBytes: 65536,
  digits: 7,
  maxCandidates: 10,
  omittedTown: "（その他）",
  credit: "出典：「位置参照情報ダウンロードサービス」（国土交通省）を加工して作成",
} as const;

export const POSTAL_FAILURES = ["postal-invalid", "postal-not-found", "postal-network", "postal-timeout", "postal-too-large", "postal-bad-response"] as const;
export type PostalFailure = (typeof POSTAL_FAILURES)[number];

export type PlaceCandidate = { readonly label: string; readonly prefecture: string; readonly latitude: number; readonly longitude: number };

export interface PostalLookupPort {
  lookup(postal: string): Promise<Result<readonly PlaceCandidate[], PostalFailure>>;
}

export const WEATHER_PLACE_RULE = "設定のパネルの天気の欄は、いまの地点（目印 place-current。settings.weather.cityLabel）、都道府県のプルダウン（目印 prefecture-select。先頭に UI_MESSAGES.prefectureNone、続けて PREFECTURES の順の name）、郵便番号の入力（目印 postal-input）と検索のボタン（目印 postal-search）、検索の状態（目印 postal-status）、候補の一覧（目印 postal-candidates）、POSTAL.credit（目印 postal-credit。常に出す）を持つ。緯度と経度の入力は置かない。プルダウンは、settings.weather の緯度と経度が PREFECTURES のどれかと一致すればその都道府県を選んだ状態、一致しなければ先頭。都道府県を選ぶと、その latitude・longitude と、cityLabel = name で settings.weather を直ちに保存する。先頭を選んでも保存しない。郵便番号の正規化: 全角の数字を半角にし、数字でない文字を除く。結果が POSTAL.digits 桁でなければ postal-invalid で、外へ問い合わせない。検索は main が行う: POSTAL.endpoint に method=POSTAL.method と postal=正規化した番号を付けて GET する（https だけ。リダイレクトを追わない）。timeoutMs を過ぎたら postal-timeout、応答が maxBytes を超えたら postal-too-large、接続できないか HTTP が 200 でなければ postal-network、JSON として読めないか形が合わなければ postal-bad-response、response.error が在るか location が 0 件なら postal-not-found。location の各件（先頭から maxCandidates 件）を候補にする: prefecture は prefecture、label は city + town（town が POSTAL.omittedTown か空なら city だけ）を FIELD_CHAR_LIMITS.cityLabel で切ったもの、latitude は y・longitude は x を数にしたもの。数にならないか、緯度が -90〜90・経度が -180〜180 に入らない件は捨て、残りが 0 件なら postal-bad-response。同じ label と prefecture の件は最初の 1 件だけ残す。画面は、候補が 1 件ならその地点で直ちに保存し、2 件以上なら候補の一覧（prefecture + label のボタン）から選ばせて保存する。保存する値は、候補の latitude・longitude と cityLabel = label。検索中は UI_MESSAGES.postalSearching を出して検索のボタンを押せなくする。postal-invalid は UI_MESSAGES.postalInvalid、postal-not-found は UI_MESSAGES.postalNotFound、ほかの失敗は UI_MESSAGES.postalFailed を postal-status に出す。settings.weather の形（latitude・longitude・cityLabel）は変えない" as const;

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
  "pull_outbox", "ack_outbox",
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
  orcaSendChat: "orca:send-chat",
  orcaAnswer: "orca:answer",
  orcaSendTodo: "orca:send-todo",
  orcaWatchChat: "orca:watch-chat",
  placeLookupPostal: "place:lookup-postal",
  ttsInstallStatus: "tts:install-status",
  ttsInstallStart: "tts:install-start",
  ttsInstallCancel: "tts:install-cancel",
  ttsInstallRemove: "tts:install-remove",
  modelList: "model:list",
  modelOpenFolder: "model:open-folder",
} as const;

export type OrcaSendChatRequest = { readonly chatId: string; readonly text: string };
export type OrcaAnswerRequest = { readonly questionId: string; readonly selected: readonly number[]; readonly freeText: string | null };
export type OrcaSendTodoRequest = { readonly todoId: string };
export type OrcaWatchChatRequest = { readonly chatId: string | null };
export type PostalLookupRequest = { readonly postal: string };

export const IPC_EVENT = { presenceChanged: "presence:changed", storeChanged: "store:changed", speechPush: "speech:push", linkChanged: "orca:link-changed", ttsInstallChanged: "tts:install-changed" } as const;

export type RendererBoot = { readonly presence: PresenceNotice; readonly link: OrcaLinkState };

export const IPC_FAILURES = ["ipc-invalid-payload", "ipc-forbidden-sender"] as const;
export type IpcFailure = (typeof IPC_FAILURES)[number];

export interface PreloadApi {
  storeSnapshot(): Promise<StoreData>;
  storeMutate(mutation: StoreMutation): Promise<Result<StoreData, StoreFailure | IpcFailure>>;
  speechRequest(trigger: SpeechTrigger): Promise<Result<SpeechPayload, IpcFailure>>;
  weatherGet(refresh: boolean): Promise<Result<WeatherView, FeedFailure | IpcFailure>>;
  newsRaw(): Promise<Result<readonly RawFeed[], FeedFailure | IpcFailure>>;
  mcpInfo(): Promise<McpInfo>;
  mcpRegenerateToken(): Promise<McpInfo>;
  windowHide(): Promise<void>;
  rendererReady(): Promise<RendererBoot>;
  orcaOpen(): Promise<Result<true, OrcaFailure | IpcFailure>>;
  orcaSendChat(request: OrcaSendChatRequest): Promise<Result<true, OrcaSendFailure | StoreFailure | IpcFailure>>;
  orcaAnswer(request: OrcaAnswerRequest): Promise<Result<true, OrcaSendFailure | StoreFailure | IpcFailure>>;
  orcaSendTodo(request: OrcaSendTodoRequest): Promise<Result<true, OrcaSendFailure | StoreFailure | IpcFailure>>;
  orcaWatchChat(request: OrcaWatchChatRequest): Promise<void>;
  placeLookupPostal(request: PostalLookupRequest): Promise<Result<readonly PlaceCandidate[], PostalFailure | IpcFailure>>;
  ttsInstallStatus(): Promise<Result<TtsInstallStatus, IpcFailure>>;
  ttsInstallStart(): Promise<Result<true, TtsInstallFailure | IpcFailure>>;
  ttsInstallCancel(): Promise<Result<true, IpcFailure>>;
  ttsInstallRemove(): Promise<Result<true, TtsInstallFailure | IpcFailure>>;
  modelList(): Promise<ModelCatalog>;
  modelOpenFolder(): Promise<Result<true, ModelFolderFailure | IpcFailure>>;
  onTtsInstallChanged(listener: (status: TtsInstallStatus) => void): () => void;
  onLinkChanged(listener: (state: OrcaLinkState) => void): void;
  onPresenceChanged(listener: (notice: PresenceNotice) => void): void;
  onStoreChanged(listener: (store: StoreData) => void): void;
  onSpeechPush(listener: (payload: SpeechPayload) => void): void;
}

export const PRELOAD_GLOBAL = "characterRoom" as const;

export const RELAY = {
  defaultHost: "127.0.0.1",
  defaultPort: 47821,
  healthPath: "/health",
  apiPrefix: "/api/v1",
  eventsPath: "/api/v1/events",
  mcpPath: "/mcp",
  assetsPrefix: "/assets/",
  modelsPrefix: "/assets/models/",
  wsProtocol: "camerin.v1",
  wsTokenProtocolPrefix: "camerin.token.",
  maxClients: 5,
  maxWsMessageBytes: 1048576,
  maxApiBodyBytes: 262144,
  maxAssetBytes: 16777216,
  tokenBytes: 32,
  tokenFileMode: 0o600,
  clientTokenFile: "client-token",
  audioCacheMax: 32,
  audioTtlMs: 120000,
  shutdownGraceMs: 5000,
} as const;

export const RELAY_ENV = {
  dataDir: "CAMERIN_DATA_DIR",
  assetRoot: "CAMERIN_ASSET_ROOT",
  host: "CAMERIN_HOST",
  port: "CAMERIN_PORT",
  allowedHosts: "CAMERIN_ALLOWED_HOSTS",
  publicUrl: "CAMERIN_PUBLIC_URL",
  orcaCli: "CAMERIN_ORCA_CLI",
  webRoot: "CAMERIN_WEB_ROOT",
} as const;

export type RelayConfig = {
  readonly dataDir: string;
  readonly assetRoot: string;
  readonly host: string;
  readonly port: number;
  readonly allowedHosts: readonly string[];
  readonly publicUrl: string;
  readonly orcaCliPath: string | null;
  readonly webRoot: string | null;
};

export const RELAY_CONFIG_FAILURES = ["relay-config-data-dir", "relay-config-asset-root", "relay-config-port", "relay-config-host", "relay-config-public-url"] as const;
export type RelayConfigFailure = (typeof RELAY_CONFIG_FAILURES)[number];

export const RELAY_CONFIG_RULE = "中継サーバーの設定は環境変数 RELAY_ENV から作る純関数 parseRelayConfig(env) が決める。dataDir は RELAY_ENV.dataDir（必須。絶対パスでなければ relay-config-data-dir）。assetRoot は RELAY_ENV.assetRoot（必須。絶対パスでなければ relay-config-asset-root）。host は RELAY_ENV.host、無ければ RELAY.defaultHost（空なら relay-config-host）。port は RELAY_ENV.port を 10 進の整数として読んだ値、無ければ RELAY.defaultPort（1〜65535 の整数でなければ relay-config-port）。allowedHosts は、host:port・127.0.0.1:port・localhost:port に、RELAY_ENV.allowedHosts をカンマで分け前後の空白を除いた空でない値を足し、重複を除いたもの（比べる時は小文字）。publicUrl は RELAY_ENV.publicUrl、無ければ http:// + host + : + port（http: か https: の URL で、パス・クエリ・フラグメント・利用者情報が無ければ末尾の / を除いて採る。そうでなければ relay-config-public-url）。orcaCliPath は RELAY_ENV.orcaCli（空なら null）。webRoot は RELAY_ENV.webRoot（空なら null）。設定の失敗は、標準エラーに失敗コードを 1 行書き、終了コード 1 で終わる。値（パス・トークン）をログに書かない" as const;

export const RELAY_AUTH_RULE = "中継サーバーは、データフォルダの MCP.tokenFile（MCP のトークン。AI エージェント用）と RELAY.clientTokenFile（クライアントのトークン。画面用）を、起動の時に読み、無いか形が合わなければ RELAY.tokenBytes バイトの乱数を base64url にした値で作り、モード RELAY.tokenFileMode で一時ファイルに書いて改名で置き換える。2 つのトークンは別の値で、比較は長さが同じ時だけ定数時間で行う。どの要求も、Host ヘッダ（小文字）が RelayConfig.allowedHosts に無ければ 403。RELAY.mcpPath は MCP のトークンだけ、RELAY.apiPrefix・RELAY.eventsPath・RELAY.assetsPrefix はクライアントのトークンだけを受け、Authorization の Bearer が合わなければ 401 と www-authenticate: Bearer。WebSocket（RELAY.eventsPath）は、Sec-WebSocket-Protocol に RELAY.wsProtocol と RELAY.wsTokenProtocolPrefix + クライアントのトークンの 2 つが在る時だけ受け、応答のサブプロトコルは RELAY.wsProtocol。RELAY.healthPath は認証なしで { ok: true } だけを返す。トークンと要求の本文をログに書かない。MCP のトークンの再発行（mcpRegenerateToken）はクライアントのトークンを変えない" as const;

export const RELAY_LIMIT_RULE = "RELAY.apiPrefix の要求の本文は RELAY.maxApiBodyBytes まで（超えたら 413、content-length の前判定と受けた量の累計の両方）。WebSocket の 1 つのメッセージは RELAY.maxWsMessageBytes まで（超えたら閉じる。閉じのコード 1009）。同時に開いている WebSocket は RELAY.maxClients まで（超えた要求は昇格の前に 503）。RELAY.mcpPath は、これまでの MCP の決まり（本文 MCP.maxBodyBytes、60 秒の窓で MCP.maxCallsPerMinute 回、JSON-RPC の batch は要素の数で数える、POST 以外は 405）。settings.mcp.enabled が false の間、RELAY.mcpPath は 404" as const;

export type SpeechMeta = Omit<SpeechPayload, "wav"> & { readonly audioPath: string | null };

export const RELAY_AUDIO_RULE = "中継サーバーは、SpeechPayload の wav が null でなければ、その WAV を RELAY.audioCacheMax 件・RELAY.audioTtlMs の保持に入れ、SpeechMeta.audioPath を RELAY.apiPrefix + /speech/audio/ + utteranceId（encodeURIComponent）にして送る。wav が null なら audioPath は null。保持の外や期限切れの audioPath は 404。応答の content-type は audio/wav。クライアントは audioPath の WAV を取ってから SpeechPayload に戻して再生に渡し、取れなければ wav を null、voiceStatus を unavailable にする" as const;

export type RelayServerEvent =
  | { readonly type: "hello"; readonly store: StoreData; readonly link: OrcaLinkState; readonly tts: TtsInstallStatus }
  | { readonly type: "store-changed"; readonly store: StoreData }
  | { readonly type: "speech"; readonly speech: SpeechMeta }
  | { readonly type: "link-changed"; readonly link: OrcaLinkState }
  | { readonly type: "tts-install-changed"; readonly tts: TtsInstallStatus }
  | { readonly type: "attention"; readonly attention: AttentionNotice };

export type RelayClientEvent = { readonly type: "presence"; readonly mode: PresenceMode };

export type AttentionNotice = { readonly kind: "needs-you" | "error" | "question"; readonly title: string; readonly body: string | null };

export const RELAY_EVENTS_RULE = "WebSocket を受けたら、最初に hello（その時点の保存データ・接続の状態・Irodori の導入の状態）を 1 回送る。その後、保存データが変わるたびに store-changed、セリフを出す時に speech（RELAY_AUDIO_RULE）、接続の状態が変わったら link-changed、Irodori の導入の状態が変わったら tts-install-changed、OS の通知に当たる知らせ（hidden の時の needs-you・error の通知と、質問）を attention として、開いているすべての WebSocket へ送る。メッセージは RelayServerEvent の JSON の文字列 1 つ。クライアントからは RelayClientEvent の presence だけを受け、JSON として読めないか形が合わないメッセージは捨てる（閉じない）。中継サーバーの在席は、開いている WebSocket の最後の presence のうち manual が 1 つでもあれば manual、無くて auto があれば auto、それ以外（WebSocket が 0 本を含む）は hidden。presence を送る前の WebSocket は hidden として数える。在席は、Orca の CLI の同期の間隔、会話を読むか、OS の通知に当たる知らせを出すか、get_status の mode に使う" as const;

export const RELAY_ROUTES = {
  storeSnapshot: { method: "GET", path: "/api/v1/store" },
  storeMutate: { method: "POST", path: "/api/v1/store/mutate" },
  speechRequest: { method: "POST", path: "/api/v1/speech/request" },
  speechAudio: { method: "GET", path: "/api/v1/speech/audio/:id" },
  weatherGet: { method: "GET", path: "/api/v1/weather" },
  newsRaw: { method: "GET", path: "/api/v1/news/raw" },
  mcpInfo: { method: "GET", path: "/api/v1/mcp/info" },
  mcpRegenerateToken: { method: "POST", path: "/api/v1/mcp/regenerate-token" },
  clientReady: { method: "POST", path: "/api/v1/client/ready" },
  orcaSendChat: { method: "POST", path: "/api/v1/orca/send-chat" },
  orcaAnswer: { method: "POST", path: "/api/v1/orca/answer" },
  orcaSendTodo: { method: "POST", path: "/api/v1/orca/send-todo" },
  orcaWatchChat: { method: "POST", path: "/api/v1/orca/watch-chat" },
  placeLookupPostal: { method: "GET", path: "/api/v1/place/postal" },
  ttsInstallStatus: { method: "GET", path: "/api/v1/tts/install" },
  ttsInstallStart: { method: "POST", path: "/api/v1/tts/install/start" },
  ttsInstallCancel: { method: "POST", path: "/api/v1/tts/install/cancel" },
  ttsInstallRemove: { method: "POST", path: "/api/v1/tts/install/remove" },
  modelList: { method: "GET", path: "/api/v1/models" },
} as const;
export type RelayRouteId = keyof typeof RELAY_ROUTES;

export const RELAY_ROUTE_RULE = "RELAY_ROUTES の要求は、本文（GET はクエリ。weatherGet は refresh=1 で refresh が true、placeLookupPostal は postal）を、これまでの IPC と同じ型ガード（src/shared/guards/ipc.ts）で確かめ、通らなければ 400 と { ok: false, code: relay-invalid-payload }。通れば、これまでの IPC の受け口と同じ service を呼び、戻り値の JSON を 200 で返す。Result の失敗も 200 で返す（失敗は本文の code で表す）。clientReady は RendererBoot から presence を除いた { link } を返し、セリフの待ち行列を流す。どの応答にも cache-control: no-store と x-content-type-options: nosniff を付ける。5xx の本文は { ok: false, code: relay-internal } だけで、内部の文言を含めない" as const;

export const RELAY_ASSET_RULE = "GET RELAY.modelsPrefix + source + / + id + / + 残りのパスは、source が MODEL_SOURCES、id が MODEL_NAME.pattern に合う時だけ扱う。残りのパスは URL のデコードをした後で、空でなく、NUL と \\ を含まず、/ で分けたどの部分も空・.・.. でなく、拡張子が .json・.png・.jpg のどれか。モデルの根は、builtin なら RelayConfig.assetRoot + / + MODEL_CATALOG.builtinDir、user なら RelayConfig.dataDir + / + MODEL_CATALOG.userDir。GET RELAY.assetsPrefix + 残りのパス（models/ で始まるものを除く）は RelayConfig.assetRoot の下の ASSET_PATHS.defaultBackground だけを扱う。ファイルの実パス（シンボリックリンクを解いたもの）が、根の実パス + 区切り（models は + id + 区切り）の下に無いか、ふつうのファイルでないか、大きさが RELAY.maxAssetBytes を超えれば 404。content-type は拡張子から application/json・image/png・image/jpeg。RelayConfig.webRoot が null でない時だけ、GET / と RELAY.apiPrefix・RELAY.assetsPrefix・RELAY.mcpPath・RELAY.healthPath の外のパスを webRoot の下のファイルとして同じ実パスの決まりで返し、応答に RELAY_WEB_CONTENT_SECURITY_POLICY を付ける" as const;

export const RELAY_FAILURES = ["relay-unauthorized", "relay-unreachable", "relay-bad-response", "relay-invalid-payload", "relay-not-configured"] as const;
export type RelayFailure = (typeof RELAY_FAILURES)[number];

export const RELAY_CONNECTION_STATES = ["connecting", "open", "reconnecting", "unauthorized", "not-configured"] as const;
export type RelayConnectionState = (typeof RELAY_CONNECTION_STATES)[number];

export const RELAY_CLIENT = { reconnectInitialMs: 1000, reconnectMaxMs: 30000, reconnectFactor: 2 } as const;

export interface RelayClient {
  readonly api: RoomApi;
  reconnect(): Promise<void>;
}

export const RELAY_CLIENT_RULE = "画面は RelayClient を 1 つだけ作り、その api を画面の全体に渡す。接続先（baseUrl とクライアントのトークン）は、作る時と reconnect のたびに PlatformPort.relayEndpoint で読み直す。reconnect は、接続の世代を進めてから、いまのソケットを閉じ、開き直しの待ちを取り消し、接続先を読み直して開き直す（以後の api の呼び出しは新しい baseUrl とトークンを使う）。接続のための非同期の処理（接続先の読み出し、ソケットを開く、ソケットの知らせ、閉じた時と開けなかった時に呼ぶ storeSnapshot）は始めた時の世代を持ち、その続きは、いまの世代でなければ捨てる（状態を変えず、開き直しを予約しない。後から開いたソケットは閉じる）。RELAY_ROUTES を Hono の hc（base は baseUrl。RELAY_ROUTES の path は RELAY.apiPrefix を含む。fetch は PlatformPort.fetch）で呼び、RELAY.eventsPath を PlatformPort.openSocket で開く。接続先が無ければ not-configured で、接続の画面（SETTINGS の connection のタブ）だけを出し、api の呼び出しは relay-unreachable を返す。onConnectionChanged は、登録の時にいまの状態でリスナーを 1 回呼ぶ。WebSocket が開いて最初の hello で保存データと接続の状態を置き換えるまで connecting、置き換えたら open、閉じたら reconnecting にして RELAY_CLIENT の間隔（初回 reconnectInitialMs、失敗のたびに reconnectFactor 倍、上限 reconnectMaxMs）で開き直す。開き直したら hello で保存データと接続の状態を置き換える。WebSocket が開けなかった時と閉じた時は、開き直す前に storeSnapshot を呼び、HTTP が 401 なら unauthorized にして開き直さない（WebSocket の失敗からは 401 を見分けない）。HTTP の呼び出しが 401 を返した時も、呼んだ時の世代がいまの世代なら unauthorized にして開き直さない。open 以外の間は、画面の上端に UI_MESSAGES.relayDisconnected の帯（目印 relay-banner）を出す。HTTP の失敗は、到達できなければ relay-unreachable、401 なら relay-unauthorized、JSON として読めないか形が合わなければ relay-bad-response の Result にして返し、例外を投げない" as const;

export interface RoomApi {
  storeSnapshot(): Promise<Result<StoreData, RelayFailure>>;
  storeMutate(mutation: StoreMutation): Promise<Result<StoreData, StoreFailure | RelayFailure>>;
  speechRequest(trigger: SpeechTrigger): Promise<Result<SpeechPayload, RelayFailure>>;
  weatherGet(refresh: boolean): Promise<Result<WeatherView, FeedFailure | RelayFailure>>;
  newsRaw(): Promise<Result<readonly RawFeed[], FeedFailure | RelayFailure>>;
  mcpInfo(): Promise<Result<McpInfo, RelayFailure>>;
  mcpRegenerateToken(): Promise<Result<McpInfo, RelayFailure>>;
  clientReady(): Promise<Result<{ readonly link: OrcaLinkState }, RelayFailure>>;
  orcaSendChat(request: OrcaSendChatRequest): Promise<Result<true, OrcaSendFailure | StoreFailure | RelayFailure>>;
  orcaAnswer(request: OrcaAnswerRequest): Promise<Result<true, OrcaSendFailure | StoreFailure | RelayFailure>>;
  orcaSendTodo(request: OrcaSendTodoRequest): Promise<Result<true, OrcaSendFailure | StoreFailure | RelayFailure>>;
  orcaWatchChat(request: OrcaWatchChatRequest): Promise<Result<true, RelayFailure>>;
  placeLookupPostal(request: PostalLookupRequest): Promise<Result<readonly PlaceCandidate[], PostalFailure | RelayFailure>>;
  ttsInstallStatus(): Promise<Result<TtsInstallStatus, RelayFailure>>;
  ttsInstallStart(): Promise<Result<true, TtsInstallFailure | RelayFailure>>;
  ttsInstallCancel(): Promise<Result<true, RelayFailure>>;
  ttsInstallRemove(): Promise<Result<true, TtsInstallFailure | RelayFailure>>;
  modelList(): Promise<Result<ModelCatalog, RelayFailure>>;
  fetchAsset(path: string): Promise<Result<Blob, RelayFailure>>;
  sendPresence(mode: PresenceMode): void;
  onConnectionChanged(listener: (state: RelayConnectionState) => void): void;
  onTtsInstallChanged(listener: (status: TtsInstallStatus) => void): () => void;
  onLinkChanged(listener: (state: OrcaLinkState) => void): void;
  onStoreChanged(listener: (store: StoreData) => void): void;
  onSpeechPush(listener: (payload: SpeechPayload) => void): void;
  onAttention(listener: (notice: AttentionNotice) => void): void;
}

export const PLATFORM_KINDS = ["desktop", "mobile", "web"] as const;
export type PlatformKind = (typeof PLATFORM_KINDS)[number];

export type PlatformCapabilities = {
  readonly presence: boolean;
  readonly tray: boolean;
  readonly localRelay: boolean;
  readonly openModelsFolder: boolean;
  readonly openOrcaApp: boolean;
  readonly windowControl: boolean;
};

export const CONNECTION_MODES = ["local", "remote"] as const;
export type ConnectionMode = (typeof CONNECTION_MODES)[number];

export type ConnectionConfig = { readonly mode: ConnectionMode; readonly url: string; readonly token: string };

export type RelayEndpoint = { readonly baseUrl: string; readonly token: string };

export const CONNECTION_FAILURES = ["connection-invalid-url", "connection-invalid-token", "connection-local-unsupported", "connection-io", "local-relay-failed"] as const;
export type ConnectionFailure = (typeof CONNECTION_FAILURES)[number];

export const CONNECTION_RULE = "接続の設定（ConnectionConfig）は端末ごとに Rust 側がアプリの設定フォルダの connection.json に置き、画面は PlatformPort.loadConnection・saveConnection で読み書きする。url は http: か https: の URL で、利用者情報・クエリ・フラグメントが無く、パスが空か / のもの（末尾の / を除いて保つ。合わなければ connection-invalid-url）。token は 43 文字の base64url（合わなければ connection-invalid-token）。mode が local の時、url と token は空文字で、capabilities().localRelay が false の端末では connection-local-unsupported。connection.json が無い時、デスクトップは mode が local、モバイルは未設定（loadConnection が null）。relayEndpoint は、local ならローカルの中継サーバー（sidecar）を起動して RELAY.healthPath が 200 を返すまで最大 10 秒待ち、baseUrl を http://127.0.0.1: + RELAY.defaultPort、token をデータフォルダの RELAY.clientTokenFile の値にする（起動できないか待ちきれなければ local-relay-failed）。remote なら url と token をそのまま返し、sidecar は起動しない。設定を保存したら、画面は接続を開き直す。トークンは画面に伏せ字で出し、ログに書かない" as const;

export const LOCAL_RELAY_RULE = "デスクトップで mode が local の時だけ、Rust 側は同梱の中継サーバーの実行ファイル（sidecar の camerin-relay）を、環境変数 RELAY_ENV.dataDir = OS のデータフォルダ + /character-room、RELAY_ENV.assetRoot = 同梱のリソースの assets、RELAY_ENV.host = RELAY.defaultHost、RELAY_ENV.port = RELAY.defaultPort で起動する。開発の時（debug のビルド）は、RELAY_ENV の値が Rust 側の環境変数に在ればそれを使う。アプリを終える時は SIGTERM を送り、RELAY.shutdownGraceMs 待っても終わらなければ止める。中継サーバーは SIGTERM・SIGINT を受けたら、同期・MCP・音声のエンジン・WebSocket を止めて終了コード 0 で終わる。sidecar が途中で終わったら、画面の接続は reconnecting になり、Rust 側は起動し直さない" as const;

export type PresenceSample = { readonly idleSeconds: number; readonly locked: boolean; readonly onBattery: boolean };

export const PRESENCE_SUSPEND_GAP_MS = 30000 as const;

export const TRAY_COMMANDS = ["open", "close", "quit"] as const;
export type TrayCommand = (typeof TRAY_COMMANDS)[number];

export interface PlatformSocket {
  send(text: string): void;
  close(): void;
}

export type PlatformSocketHandlers = {
  readonly onOpen: () => void;
  readonly onMessage: (text: string) => void;
  readonly onClose: () => void;
};

export interface PlatformPort {
  readonly kind: PlatformKind;
  capabilities(): PlatformCapabilities;
  loadConnection(): Promise<Result<ConnectionConfig | null, ConnectionFailure>>;
  saveConnection(config: ConnectionConfig): Promise<Result<true, ConnectionFailure>>;
  relayEndpoint(): Promise<Result<RelayEndpoint | null, ConnectionFailure>>;
  fetch(input: string, init: RequestInit): Promise<Response>;
  openSocket(url: string, protocols: readonly string[], handlers: PlatformSocketHandlers): Promise<Result<PlatformSocket, RelayFailure>>;
  onPresenceSample(listener: (sample: PresenceSample) => void): void;
  onTrayCommand(listener: (command: TrayCommand) => void): void;
  onCloseRequested(listener: () => void): void;
  onSecondInstance(listener: () => void): void;
  showWindow(focus: boolean): Promise<void>;
  hideWindow(): Promise<void>;
  setTrayTitle(title: string): Promise<void>;
  notify(notice: AttentionNotice): Promise<void>;
  openExternal(url: string): Promise<Result<true, "open-failed">>;
  openOrcaApp(appPath: string): Promise<Result<true, OrcaFailure>>;
  openModelsFolder(): Promise<Result<true, ModelFolderFailure>>;
  copyText(text: string): Promise<boolean>;
  quit(): Promise<void>;
}

export const PLATFORM_RULE = "画面の外の操作（通信・ウィンドウ・トレイ・通知・外部の画面を開く・在席の観測・接続の設定）は PlatformPort だけを通す。src/renderer/platform/tauri.ts が Tauri の実装（デスクトップは presence・tray・localRelay・openOrcaApp・windowControl が true で、openModelsFolder は接続の設定の mode が local の時だけ true。capabilities() は起動の時と saveConnection が成功した時に読み直した接続の設定から返す。モバイルはすべて false）、src/renderer/platform/web.ts が E2E 用の実装（ブラウザの fetch と WebSocket。接続先はページの URL のフラグメントの relay と token。capabilities は presence と windowControl だけ true で、在席の観測とウィンドウの操作はテストのフック window.__camerinTest から与え、記録する）。どちらを使うかはビルドの定数 __CAMERIN_PLATFORM__（tauri か web）で決め、tauri のビルドに web.ts を含めない。capabilities が false の操作は呼ばず、その操作の部品（トレイの題、フォルダを開くボタン、Orca を開くボタン、在席による表示と非表示）を置かない。openExternal は https: の URL だけを開く。デスクトップの在席は、Rust 側が PRESENCE_TIMING.pollIntervalMs ごとに PresenceSample（idleSeconds は ioreg の IOHIDSystem の HIDIdleTime を秒にしたもの、locked は ioreg の IOConsoleUsers の CGSSessionScreenIsLocked、onBattery は pmset -g batt が Battery Power を含むか）を送り、画面が PRESENCE_TRANSITIONS で遷移を決めて showWindow・hideWindow を呼び、在席を RoomApi.sendPresence で中継サーバーへ送る。前の PresenceSample を受けた時から壁時計で PRESENCE_SUSPEND_GAP_MS を超えて次の PresenceSample が届いたら（機械のスリープからの復帰）、その sample を当てる前に suspend の遷移を当てる。ウィンドウを隠している間も画面の処理が止まらないよう、Tauri のウィンドウの backgroundThrottling を disabled にする。モバイルとウィンドウが見えている間の在席は、ページが見えていれば manual、見えなければ hidden。トレイの open は open-manual、close は close、quit は PlatformPort.quit。ウィンドウを閉じる操作（閉じるボタンと Cmd+Q）は onCloseRequested で close として扱い、アプリを終えない。2 つ目の起動と、macOS で Dock のアイコンを押した時（RunEvent::Reopen）は、どちらも onSecondInstance で open-manual" as const;

export const FORBIDDEN_IMPORTS = ["@babylonjs/", "babylonjs", "three", "@pixi/", "pixi.js", "pixi-live2d-display", "phaser", "playcanvas", "ogl", "regl", "twgl.js", "meshoptimizer", "@gltf-transform/"] as const;

export const FORBIDDEN_IMPORT_RULE = "FORBIDDEN_IMPORTS の値が / で終わる時は、import の指定子がその値で始まれば一致。それ以外は、指定子がその値と同じか、その値 + / で始まれば一致。src と scripts のどの層も、一致する import を持たない。renderer の描画は WebGL2RenderingContext を直接使う" as const;

export const STAGE_FAILURES = ["asset-load-failed", "render-backend-unsupported"] as const;
export type StageFailure = (typeof STAGE_FAILURES)[number];


export const PROTOCOL_FAILURES = ["protocol-not-found"] as const;
export type ProtocolFailure = (typeof PROTOCOL_FAILURES)[number];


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

export const OUTBOX_EVENTS = ["pull", "ack"] as const;
export type OutboxEvent = (typeof OUTBOX_EVENTS)[number];
export const OUTBOX_TRANSITIONS: Readonly<Record<OutboxState, Readonly<Record<OutboxEvent, OutboxState>>>> = {
  queued: { pull: "pulled", ack: "acked" },
  pulled: { pull: "pulled", ack: "acked" },
  acked: { pull: "acked", ack: "acked" },
} as const;

export const ORCA_LIFECYCLE_RULE = "質問と回収キューのエントリの状態は、QUESTION_TRANSITIONS・OUTBOX_TRANSITIONS の表だけで決まる。absent は保存データに無い状態で、質問の unanswered と answered は answered の欄の false と true。表の値が状態なら、その状態にする（absent なら保存データから取り除く）。値が失敗コードなら、保存データを変えずにそのコードを返す。answer は、outbox.answer と question.mark-answered の両方が当てる。ack-answer は、回収キューのエントリが queued か pulled から acked になった時にだけ、対象へ当てる。ack-answer の対象は、id がエントリの questionId と同じで、askedAt がエントリの askedAt と同じ質問（無ければ absent として扱う）。回答のエントリの askedAt は、回答した時の質問の askedAt。close-item は、その item の番号を持つ質問のうち、id が ORCA_CLI.questionIdPrefix で始まらないものすべてに当てる。CLI の質問（id が questionIdPrefix で始まる）は、ORCA_SOURCE_RULE の反映で、写しに無くなった時に取り除く" as const;
export type ResolvedLine = { readonly text: string; readonly expression: Expression; readonly origin: SpeechOrigin; readonly fixedLineId: FixedLineId | null };

export const ANNOUNCE_RULE = "MCP と CLI の同期が起点のセリフ（speak の注入、通知、質問、チャットの返信）は、在席が manual の時だけ直ちに renderer へ送る。その時に待ち行列が残っていれば、先に待ち行列を古い順に送る。それ以外は待ち行列に積み、在席が manual で接続中になった時に古い順に送る。未接続の間は送らない。同じ定型セリフは待ち行列に 1 件だけ持つ。injectedTtlMs を過ぎたものは捨てる" as const;

export const SPEECH_PLAY_RULE = "renderer は、main から届いたセリフ（speech:push）と manual になった時の挨拶を、届いた順に 1 件ずつ最後まで再生する。利用者の操作起点のセリフ（tap・panel-open・weather-open・news-reaction）は、再生中のセリフを止めて直ちに再生する。割り込んだセリフが終わったら、待たせているセリフを届いた順に続ける" as const;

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
}>;

export const ORCA_COMMAND_TOOLS = [
  "add_news", "upsert_schedule", "sync_items", "upsert_item", "close_item", "sync_tasks", "upsert_task",
  "notify", "ask_question", "cancel_question", "sync_chats", "post_chat_message",
] as const;
export type OrcaCommandTool = (typeof ORCA_COMMAND_TOOLS)[number];
export type OrcaCommand = { readonly [K in OrcaCommandTool]: { readonly tool: K; readonly input: McpToolInputs[K] } }[OrcaCommandTool];
export type OrcaCommandOutput = McpToolOutputs[OrcaCommandTool];

export type McpToolFailure = StoreFailure | "mcp-queue-full";

export const MCP_RESULT_RULE = "ツールの成功は content に type text の 1 件で、text は McpToolOutputs の値の JSON。失敗は isError: true で、text は { code: McpToolFailure } の JSON。入力スキーマに合わない呼び出しは SDK が isError で返し、ツールの手順を実行しない" as const;

export const QUESTION_RULE = "ask_question は同じ id の質問を置き換え、未回答に戻す。options が 0 件なら allowFreeText は true。recommended は options の添字。回答は、multi が false なら選択 1 件まで、選択 0 件かつ自由入力が空は不可、allowFreeText が false なら自由入力は不可。ask_question の id は ORCA_CLI.questionIdPrefix で始まらない" as const;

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
  topBar: "top-bar",
  todoButton: "todo-button",
  voiceToggle: "voice-toggle",
  chatBar: "chat-bar",
  chatTarget: "chat-target",
  chatInput: "chat-input",
  chatSend: "chat-send",
  postalInput: "postal-input",
  postalSearch: "postal-search",
  postalCandidates: "postal-candidates",
  postalStatus: "postal-status",
  postalCredit: "postal-credit",
  prefectureSelect: "prefecture-select",
  placeCurrent: "place-current",
  ttsEngineSelect: "tts-engine-select",
  ttsInstallStatus: "tts-install-status",
  ttsInstallStart: "tts-install-start",
  ttsInstallProgress: "tts-install-progress",
  ttsInstallCancel: "tts-install-cancel",
  ttsInstallRemove: "tts-install-remove",
  ttsConsent: "tts-consent",
  ttsEthics: "tts-ethics",
  irodoriVoicePath: "irodori-voice-path",
  irodoriBinaryPath: "irodori-binary-path",
  irodoriModelPath: "irodori-model-path",
  ttsTest: "tts-test",
  ttsTestStatus: "tts-test-status",
  settingsTabs: "settings-tabs",
  settingsTabPrefix: "settings-tab:",
  settingsTabpanelPrefix: "settings-tabpanel:",
  modelSelect: "model-select",
  modelStatus: "model-status",
  modelReload: "model-reload",
  modelFolder: "model-folder",
  modelFolderOpen: "model-folder-open",
  splitList: "split-list",
  splitDetail: "split-detail",
  splitBack: "split-back",
  chatPaneForm: "chat-pane-form",
  chatPaneInput: "chat-pane-input",
  chatPaneSend: "chat-pane-send",
  newsDetail: "news-detail",
  newsReact: "news-react",
  newsOpenLink: "news-open-link",
  noticeSelect: "notice-select",
  noticeDetail: "notice-detail",
  relayBanner: "relay-banner",
  connectionForm: "connection-form",
  connectionMode: "connection-mode",
  connectionUrl: "connection-url",
  connectionToken: "connection-token",
  connectionSave: "connection-save",
  connectionStatus: "connection-status",
} as const;

export const CONNECTION_TAB_RULE = "設定のパネルの connection のタブは、ほかのタブと別の form（目印 connection-form）で、接続先の種類（目印 connection-mode。capabilities().localRelay が true の端末だけ local と remote の 2 つ、false の端末は remote だけ）、URL の入力（目印 connection-url。mode が remote の時だけ）、トークンの入力（目印 connection-token。type は password。mode が remote の時だけ）、保存のボタン（目印 connection-save）、いまの接続の状態（目印 connection-status。RelayConnectionState を UI_MESSAGES の connection の文にしたもの）を置く。保存で PlatformPort.saveConnection を呼び、成功したら接続を開き直し、失敗したら失敗コードを UI_MESSAGES の文にして connection-status に出す。接続が not-configured か unauthorized の間は、設定のパネルをこのタブで開いた状態にし、ほかのパネルとメニューは開けない。保存が成功したら、capabilities() と接続の状態を読み直して描き直す。画面の起動は 2 つに分ける。パネル・接続の帯・設定のパネルはすぐに組む。最初のモデルの一覧と描くモデルの読み込み、clientReady、キャラクターの動きの開始は、接続が最初に open になった時に 1 回だけ行う（それまでは canvas に何も描かず、読み込みの失敗として扱わない。再読込と保存データの変更によるモデルの切り替えも、それまでは始めない。最初の読み込みは、その時点の保存データの settings.display.model で行う。clientReady が失敗しても、キャラクターの動きの開始へ進む）。2 回目以降に open になった時は、hello で保存データと接続の状態を置き換えるだけにする" as const;

export const DEV_ENV = { assetRoot: "CHARACTER_ROOM_ASSET_ROOT", userData: "CHARACTER_ROOM_USER_DATA", orcaCli: "CHARACTER_ROOM_ORCA_CLI", rule: "app.isPackaged が false の時だけ読む" } as const;

export type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

export const UI_MESSAGES = { sceneFailed: "お部屋を読み込めませんでした。", weatherFailed: "天気を取得できませんでした。", weatherLoading: "天気を取得中", weatherRetry: "再試行", weatherRefresh: "更新", windowHide: "お部屋を閉じる", newsEmpty: "ニュースはまだありません。", outboxQueued: "送信待ち", outboxPulled: "回収済み", outboxAcked: "受領済み", openOrca: "Orca を開く", weatherFailedShort: "取得失敗", chatPlaceholder: "Orca へメッセージを送る", chatNoDestination: "送り先のチャットがありません", chatSend: "送信", chatSendFailed: "送れませんでした。Orca の状態を確かめてください。", chatUntitled: "無題のチャット", chatHome: "ホーム", chatEmpty: "まだ会話がありません。", todoButton: "Todo", todoEmpty: "Todo はまだありません。", todoSend: "Orca ホームチャットへ送る", todoSent: "送信済み", todoSendFailed: "Todo を送れませんでした。", answerFailed: "回答を送れませんでした。", postalInvalid: "郵便番号は 7 桁の数字で入れてください。", postalNotFound: "該当する郵便番号がありません。都道府県から選んでください。", postalFailed: "検索できませんでした。都道府県から選んでください。", postalSearching: "検索中", prefectureNone: "都道府県を選ぶ", ttsEngineAivis: "AivisSpeech", ttsEngineIrodori: "Irodori-TTS", ttsDownload: "ダウンロード（約 1.7 GB）", ttsCancel: "取り消す", ttsRemove: "削除して容量を空ける", ttsRemoveConfirm: "もう一度押すと、実行ファイルとモデルを削除します", ttsConsent: "利用の条件に同意する", ttsUnsupported: "この機械では自動ダウンロードに対応していません。実行ファイルとモデルのパスを指定すると使えます。", ttsEthics: "Irodori-TTS の利用の条件: 本人の同意なく声をまねること、人をだます音声を作ることは禁じられています。", ttsLicense: "speech.cpp と Irodori-TTS のモデルは MIT License、irodori-cpu は Apache License 2.0 です。", modelLabel: "モデル・衣装", modelReload: "再読込", modelFolderGuide: "自分のモデルや衣装は、次のフォルダに 1 体ずつフォルダを作って置きます:", modelFolderOpen: "フォルダを開く", modelFolderFailed: "フォルダを開けませんでした。", modelFallback: "選んだモデルを読み込めなかったので、いつものモデルで表示しています。", modelShowing: "表示中: ", modelFallbackStatus: "選んだモデルを読み込めないため、既定のモデルで表示しています: ", modelUserSuffix: "（追加）", modelMissing: "見つからないモデル: ", voiceToggleOn: "読み上げをオフにする", voiceToggleOff: "読み上げをオンにする", ttsTest: "試し聞き", ttsTestRunning: "音声を用意しています。", ttsTestPlayed: "次のエンジンで再生しました: ", ttsTestFailed: "音声を出せませんでした。エンジンの導入状態やパスを確認してください。", ttsTestMuted: "読み上げがオフのため、音声を出しませんでした。", ttsTestSaveFailed: "設定を保存できなかったため、試し聞きできませんでした。", splitBack: "一覧へ戻る", splitEmpty: "項目を選んでください。", newsReact: "読み上げて反応する", newsOpenLink: "元の記事を開く", newsOpenFailed: "記事を開けませんでした。", noticeItemPrefix: "item #", relayDisconnected: "中継サーバーにつながっていません。再接続しています。", relayUnauthorized: "中継サーバーのトークンが違います。接続の設定を確かめてください。", connectionTab: "接続", connectionLocal: "この Mac の中継サーバー", connectionRemote: "別の機械の中継サーバー", connectionUrl: "中継サーバーの URL", connectionToken: "クライアントのトークン", connectionSave: "保存して接続", connectionStateConnecting: "接続しています", connectionStateOpen: "接続しています（正常）", connectionStateReconnecting: "再接続しています", connectionStateUnauthorized: "トークンが違います", connectionStateNotConfigured: "接続先が未設定です", connectionInvalidUrl: "URL は http:// か https:// で始まる、パスの無い形で入れてください。", connectionInvalidToken: "トークンは 43 文字の英数字と - _ で入れてください。", connectionLocalUnsupported: "この端末ではローカルの中継サーバーを使えません。", connectionIo: "接続の設定を保存できませんでした。", connectionLocalFailed: "ローカルの中継サーバーを起動できませんでした。" } as const;

export const SETTINGS_TAB_IDS = ["weather", "voice", "display", "news", "mcp", "orca", "connection"] as const;
export type SettingsTabId = (typeof SETTINGS_TAB_IDS)[number];

export const TTS_PHASE_MESSAGES: Readonly<Record<TtsInstallPhase, string>> = { unsupported: "未対応", absent: "未導入", "downloading-runtime": "実行ファイルを取得中", "downloading-model": "モデルを取得中", verifying: "検証中", ready: "導入済み", failed: "失敗" } as const;

export const TTS_FAILURE_MESSAGES: Readonly<Record<TtsInstallFailure, string>> = { "tts-install-unsupported": "この機械では対応していません。", "tts-install-busy": "取得中です。", "tts-install-network": "通信できませんでした。", "tts-install-forbidden-host": "想定していない宛先へ案内されたため中止しました。", "tts-install-stalled": "通信が進まないため中止しました。", "tts-install-too-large": "大きさが想定を超えたため中止しました。", "tts-install-checksum": "検証に失敗しました。もう一度お試しください。", "tts-install-archive": "書庫を展開できませんでした。", "tts-install-disk": "空き容量が足りないか、書き込めませんでした。", "tts-install-cancelled": "取り消しました。" } as const;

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
  loadModel(model: StageModelSource): Promise<Result<true, StageFailure>>;
}

export type StageModelSource = { readonly ref: ModelRef; readonly rootUrl: string };

export const STAGE_RULE = "run に渡した frame は、描画先が見えている間（setVisible が true で、ページが見えている間）だけ、画面の更新ごとに呼ぶ。描くのは、frame が返した load が idle なら RENDER_POLICY.idleFps、active なら activeFps の間隔で、frame が返した pose を使う。見えていない間は frame も描画も呼ばない（0fps）。描画先の解像度は、CSS の大きさ × min(端末の画素比, normalMaxPixelRatio)。setOnBattery が true の間は CSS の大きさ × powerSavePixelRatio。isCharacterHit の x と y は描画先の左上からの CSS の画素で、最後に描いた姿勢の当たり判定の矩形で判定する。pose.visible が false の間は false。WebGL2 のコンテキストを失った時は描画を止め、戻った時に、いまのモデルの GPU の資源を作り直して続ける。loadModel は、rootUrl + MODEL_FILES の定義ファイルと画像を読み、MODEL_CHECK_RULE の (2)・(3) と同じ検査を当て、GPU の資源を作ってから、描くモデルを差し替えて前のモデルの GPU の資源を消し、ok を返す。読めない・検査に通らない時は asset-load-failed、GPU の資源を作れない時は render-backend-unsupported を返し、作れた分の GPU の資源を消し、描くモデルを変えない。コンテキストを失っている間の loadModel は、読みと検査だけを行ってモデルを差し替え、戻った時にそのモデルで GPU の資源を作る。後から呼んだ loadModel が先に終わったら、先に呼んだ分の結果は描かずに消し、asset-load-failed を返す" as const;

export type StageBootFailure = StageFailure;

export const STAGE_STATE = { attribute: "data-stage", ready: "ready", failed: "failed", modelAttribute: "data-model" } as const;
export const STAGE_STATE_RULE = "描画先の要素の STAGE_STATE.attribute は、起動に成功して最初の 1 枚を描いた時に ready、起動に失敗した時に failed にする。失敗した時は UI_MESSAGES.sceneFailed を吹き出しに出し、HUD と天気とセリフは動かし続ける" as const;


export const FIELD_CHAR_LIMITS = {
  id: 64, ids: 64, chatId: 64, questionId: 64, todoId: 64, messageId: 64, noticeId: 64, newsId: 64,
  title: 120, label: 120, botName: 120,
  description: 2000, doneMeans: 2000, detail: 2000, text: 2000, freeText: 2000, memo: 2000,
  summary: 400, body: 400, reactionText: 400,
  category: 40, tag: 40, agent: 40, cityLabel: 40, postal: 16,
  date: 40, time: 40, at: 40, createdAt: 40, updatedAt: 40, askedAt: 40, publishedAt: 40, lastActivityAt: 40, sentAt: 40,
  url: 2048, enginePath: 2048, appPath: 2048, feedUrls: 2048, binaryPath: 2048, modelPath: 2048, voiceFilePath: 2048, displayName: 40,
} as const;

export const CHAT_MESSAGE_RULE = "orca.messages は、orca.chats に在る chatId のメッセージだけを持ち、chatId ごとに STORE_LIMITS.messagesPerChat 件まで。sync_chats は、新しい chats に無い chatId のメッセージを取り除く" as const;
export const FIELD_LIMIT_RULE = "保存データ・IPC の引数・MCP の入力の文字列の欄は、欄の名前で FIELD_CHAR_LIMITS を引いた文字数まで（feedUrls と ids は 1 件ごと）。型ガード・zod のスキーマ・画面の入力欄は、この表だけを読む。例外は MCP の speak の text で、TTS.maxTextChars まで。表に無い名前の文字列の欄は、契約の列挙の値だけを取る。文字数は文字列の length（UTF-16 の符号単位）で数える。末尾を切る時は、サロゲートペアを割らない位置で、length が上限以下で最も長くなるように切る" as const;

export const LIST_OVERFLOW = {
  schedule: "reject",
  todos: "drop-oldest-done-then-reject",
  items: "reject",
  tasks: "reject",
  questions: "reject",
  chats: "reject",
  questionOptions: "reject",
  feedUrls: "reject",
  news: "drop-oldest",
  notices: "drop-oldest",
  messagesPerChat: "drop-oldest",
  outbox: "drop-oldest-acked-then-reject",
} as const;

export const LIST_OVERFLOW_RULE = "上限に達したリストへの追加は、reject なら store-limit-exceeded で保存データを変えない。drop-oldest なら古いものから捨てて上限に収める。outbox は、古い acked から捨て、acked が無ければ store-limit-exceeded。todos は、古い完了済み（done が true）から捨て、完了済みが無ければ store-limit-exceeded。同じ ID の差し替えは追加に数えない" as const;

export type IpcReply =
  | StoreData
  | McpInfo
  | RendererBoot
  | null
  | Result<StoreData, StoreFailure | IpcFailure>
  | Result<SpeechPayload, IpcFailure>
  | Result<WeatherView, FeedFailure | IpcFailure>
  | Result<readonly RawFeed[], FeedFailure | IpcFailure>
  | Result<true, OrcaFailure | IpcFailure>
  | Result<true, OrcaSendFailure | StoreFailure | IpcFailure>
  | Result<readonly PlaceCandidate[], PostalFailure | IpcFailure>
  | Result<TtsInstallStatus, IpcFailure>
  | Result<true, TtsInstallFailure | IpcFailure>
  | Result<true, IpcFailure>
  | ModelCatalog
  | Result<true, ModelFolderFailure | IpcFailure>;