import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { ASSET_PATHS, DEFAULT_SETTINGS, FIXED_LINES } from "../../../src/contract/types";
import type {
  EngineOwnership,
  Json,
  PhonemeTimeline,
  ResolvedLine,
  Result,
  Settings,
  TtsEnginePort,
  TtsFailure,
  TtsSynthesis,
  VoiceFiles,
  VoiceManifestEntry,
} from "../../../src/contract/types";
import { createVoiceFiles } from "../../../src/main/adapters/voice-files";
import type { EngineLifecycle } from "../../../src/main/services/engine-lifecycle";
import { createVoiceService } from "../../../src/main/services/voice";

const STYLE = 888;
const OTHER_STYLE = 999;
const PREBUILT_FILE = "voice/tap-1.wav";
const PREBUILT_WAV = new Uint8Array([1, 1, 1]);
const SYNTH_WAV = new Uint8Array([2, 2, 2]);
const TIMELINE: PhonemeTimeline = { cues: [{ startSec: 0, endSec: 0.1, viseme: "rest" }] };

const FIXED: ResolvedLine = {
  text: FIXED_LINES["tap-1"].text,
  expression: FIXED_LINES["tap-1"].expression,
  origin: "fixed",
  fixedLineId: "tap-1",
};
const TEMPLATE: ResolvedLine = {
  text: "「新機能」というニュースです。",
  expression: "neutral",
  origin: "template",
  fixedLineId: null,
};
const INJECTED: ResolvedLine = {
  text: "ビルドが終わりました。",
  expression: "happy",
  origin: "injected",
  fixedLineId: null,
};

const sha256 = (text: string): string => `sha:${text}`;

const settingsWith = (voice: Partial<Settings["voice"]> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  voice: { ...DEFAULT_SETTINGS.voice, speakerStyleId: STYLE, ...voice },
});

const entryFor = (line: ResolvedLine, speakerStyleId: number): VoiceManifestEntry => ({
  lineId: "tap-1",
  textSha256: sha256(line.text),
  speakerStyleId,
  file: PREBUILT_FILE,
});

type Scenario = {
  readonly manifest: readonly VoiceManifestEntry[];
  readonly prebuiltFiles: Readonly<Record<string, Uint8Array>>;
  readonly ensure: Result<EngineOwnership, TtsFailure>;
  readonly styleIds: Result<readonly number[], TtsFailure>;
  readonly synthesis: Result<TtsSynthesis, TtsFailure>;
};

const BASE_SCENARIO: Scenario = {
  manifest: [],
  prebuiltFiles: {},
  ensure: { ok: true, value: "owned" },
  styleIds: { ok: true, value: [STYLE] },
  synthesis: { ok: true, value: { wav: SYNTH_WAV, timeline: TIMELINE } },
};

const setup = (overrides: Partial<Scenario> = {}, realFiles: VoiceFiles | null = null) => {
  const scenario: Scenario = { ...BASE_SCENARIO, ...overrides };
  const calls = { ensure: 0, noteUse: 0, synth: 0, cacheWrites: 0, listStyleIds: 0 };
  const synthRequests: { readonly text: string; readonly speakerStyleId: number }[] = [];
  const cache = new Map<string, Uint8Array>();

  const engine: TtsEnginePort = {
    id: "aivis",
    health: async () => true,
    listStyleIds: async () => {
      calls.listStyleIds += 1;
      return scenario.styleIds;
    },
    synthesize: async (request) => {
      calls.synth += 1;
      synthRequests.push(request);
      return scenario.synthesis;
    },
  };
  const lifecycle: EngineLifecycle = {
    ensureRunning: async () => {
      calls.ensure += 1;
      return scenario.ensure;
    },
    noteUse: () => {
      calls.noteUse += 1;
    },
    shutdown: async () => undefined,
    ownership: () => "owned",
  };
  const files: VoiceFiles = realFiles ?? {
    manifest: async () => ({ version: 1, engine: "aivis", entries: scenario.manifest }),
    readPrebuilt: async (file) => scenario.prebuiltFiles[file] ?? null,
    readCache: async (key) => cache.get(key) ?? null,
    writeCache: async (key, wav) => {
      calls.cacheWrites += 1;
      cache.set(key, wav);
    },
  };

  return { service: createVoiceService({ engine, lifecycle, files, sha256 }), calls, synthRequests };
};

const makeAssetRoot = async (manifest: Json): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "character-room-voice-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, ASSET_PATHS.voiceDir), { recursive: true });
  await writeFile(join(root, ASSET_PATHS.voiceManifest), JSON.stringify(manifest), "utf8");
  await writeFile(join(root, PREBUILT_FILE), PREBUILT_WAV);
  return root;
};

describe("voice", () => {
  it("tm-voice-partial-manifest: 一覧に台帳に無い lineId が混ざっていても、残りのセリフの事前音声が使われる", async () => {
    const unlisted = { ...entryFor(FIXED, STYLE), lineId: "login-bonus", file: "voice/login-bonus.wav" };
    const assetRoot = await makeAssetRoot({ version: 1, engine: "aivis", entries: [unlisted, entryFor(FIXED, STYLE)] });
    const { service, calls } = setup({}, createVoiceFiles(assetRoot, join(assetRoot, "cache")));

    const result = await service.obtain(FIXED, settingsWith());

    expect({ voiceStatus: result.voiceStatus, wav: result.wav, ensureCalls: calls.ensure, synthCalls: calls.synth }).toEqual({
      voiceStatus: "audio",
      wav: PREBUILT_WAV,
      ensureCalls: 0,
      synthCalls: 0,
    });
  });

  it("ts-voice-prebuilt: 事前生成の音声がある定型セリフは、エンジンを起動せずにその音声を返す", async () => {
    const { service, calls } = setup({
      manifest: [entryFor(FIXED, STYLE)],
      prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV },
    });

    const result = await service.obtain(FIXED, settingsWith());

    const ensureCalls = calls.ensure;
    expect([result.voiceStatus, ensureCalls]).toEqual(["audio", 0]);
    expect(result.wav).toEqual(PREBUILT_WAV);
    expect(calls.synth).toBe(0);
  });

  it("ts-voice-cache: 合成した定型セリフはキャッシュに書き、2 回目は合成しない", async () => {
    const { service, calls } = setup();

    const first = await service.obtain(FIXED, settingsWith());
    const second = await service.obtain(FIXED, settingsWith());

    const synthCalls = calls.synth;
    expect(synthCalls).toBe(1);
    expect([first.voiceStatus, second.voiceStatus]).toEqual(["audio", "audio"]);
    expect(first.timeline).toEqual(TIMELINE);
    expect(second.wav).toEqual(SYNTH_WAV);
    expect([calls.cacheWrites, calls.ensure, calls.noteUse]).toEqual([1, 1, 1]);
  });

  it("ts-voice-cache: 話者スタイルが違えば、キャッシュに当たらず合成する", async () => {
    const { service, calls, synthRequests } = setup();

    await service.obtain(FIXED, settingsWith());
    await service.obtain(FIXED, settingsWith({ speakerStyleId: OTHER_STYLE }));
    await service.obtain(FIXED, settingsWith({ speakerStyleId: OTHER_STYLE }));

    expect(synthRequests.map((request) => request.speakerStyleId)).toEqual([STYLE, OTHER_STYLE]);
    expect(calls.cacheWrites).toBe(2);
  });

  it.each([
    { name: "template", line: TEMPLATE },
    { name: "injected", line: INJECTED },
  ])("ts-voice-template-no-cache: $name のセリフは毎回合成し、キャッシュに書かない", async ({ line }) => {
    const { service, calls } = setup({
      manifest: [entryFor(line, STYLE)],
      prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV },
    });

    const first = await service.obtain(line, settingsWith());
    await service.obtain(line, settingsWith());

    const synthCalls = calls.synth;
    const cacheWrites = calls.cacheWrites;
    expect([synthCalls, cacheWrites]).toEqual([2, 0]);
    expect(first.wav).toEqual(SYNTH_WAV);
  });

  it("ts-voice-muted: 読み上げが切の時は muted で、音声を調達しない", async () => {
    const { service, calls } = setup({
      manifest: [entryFor(FIXED, STYLE)],
      prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV },
    });

    const result = await service.obtain(FIXED, settingsWith({ enabled: false }));

    const ensureCalls = calls.ensure;
    expect([result.voiceStatus, result.wav, ensureCalls]).toEqual(["muted", null, 0]);
    expect([result.timeline, calls.synth, calls.cacheWrites]).toEqual([null, 0, 0]);
  });

  it.each([
    {
      name: "合成が tts-http-error",
      overrides: { synthesis: { ok: false, code: "tts-http-error" } } satisfies Partial<Scenario>,
      expectedSynthCalls: 1,
    },
    {
      name: "起動が tts-engine-missing",
      overrides: { ensure: { ok: false, code: "tts-engine-missing" } } satisfies Partial<Scenario>,
      expectedSynthCalls: 0,
    },
  ])("ts-voice-unavailable: $name の時は unavailable で、音声なしで返す", async ({ overrides, expectedSynthCalls }) => {
    const { service, calls } = setup(overrides);

    const result = await service.obtain(FIXED, settingsWith());

    expect([result.voiceStatus, result.wav]).toEqual(["unavailable", null]);
    expect([result.timeline, calls.synth, calls.cacheWrites]).toEqual([null, expectedSynthCalls, 0]);
  });

  it.each([
    { name: "manifest の話者スタイルが設定と違う", entry: entryFor(FIXED, OTHER_STYLE) },
    { name: "manifest のテキストの SHA-256 が違う", entry: { ...entryFor(FIXED, STYLE), textSha256: sha256("別のセリフ") } },
  ])("ts-voice-manifest-mismatch: $name の時は、事前生成を使わずに合成する", async ({ entry }) => {
    const { service, calls } = setup({
      manifest: [entry],
      prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV },
    });

    const result = await service.obtain(FIXED, settingsWith());

    const synthCalls = calls.synth;
    expect(synthCalls).toBe(1);
    expect([result.voiceStatus, result.wav]).toEqual(["audio", SYNTH_WAV]);
  });

  it("話者スタイルが未設定で、manifest にその定型セリフのエントリがある時は、エンジンを起動せずに事前生成の音声を返す", async () => {
    const { service, calls } = setup({
      manifest: [entryFor(FIXED, STYLE)],
      prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV },
    });

    const result = await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));

    const ensureCalls = calls.ensure;
    expect([result.voiceStatus, ensureCalls]).toEqual(["audio", 0]);
    expect(result.wav).toEqual(PREBUILT_WAV);
    expect(calls.synth).toBe(0);
  });

  it.each([
    { name: "定型セリフ", line: FIXED },
    { name: "template のセリフ", line: TEMPLATE },
  ])(
    "話者スタイルが未設定で、manifest の先頭のエントリと違う話者スタイルのエントリしか合わない時は、$name を先頭のエントリの話者スタイルで合成する",
    async ({ line }) => {
      const { service, synthRequests } = setup({
        manifest: [{ ...entryFor(INJECTED, 5), lineId: "tap-2" }, entryFor(FIXED, OTHER_STYLE)],
        prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV },
        styleIds: { ok: true, value: [7, 8] },
      });

      const result = await service.obtain(line, settingsWith({ speakerStyleId: null }));

      expect([result.voiceStatus, result.wav]).toEqual(["audio", SYNTH_WAV]);
      expect(synthRequests).toEqual([{ text: line.text, speakerStyleId: 5 }]);
    },
  );

  it("話者スタイルが未設定で、manifest が 0 件の時は、listStyleIds の先頭で合成し、同じ話者スタイルをキャッシュに使う", async () => {
    const { service, calls, synthRequests } = setup({ styleIds: { ok: true, value: [7, 8] } });

    const first = await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));
    const second = await service.obtain(FIXED, settingsWith({ speakerStyleId: 7 }));

    expect(first.voiceStatus).toBe("audio");
    expect(synthRequests).toEqual([{ text: FIXED.text, speakerStyleId: 7 }]);
    expect([second.voiceStatus, calls.synth, calls.cacheWrites]).toEqual(["audio", 1, 1]);
  });

  it("話者スタイルが未設定で manifest が 0 件の時、listStyleIds の先頭のスタイルのキャッシュがあれば、合成せずにそれを返す", async () => {
    const { service, calls } = setup({ styleIds: { ok: true, value: [7, 8] } });
    await service.obtain(FIXED, settingsWith({ speakerStyleId: 7 }));

    const result = await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));

    expect([result.voiceStatus, result.wav, result.timeline]).toEqual(["audio", SYNTH_WAV, null]);
    expect([calls.synth, calls.cacheWrites, calls.ensure, calls.noteUse]).toEqual([1, 1, 2, 1]);
  });

  it("話者スタイルが未設定で manifest が 0 件の時、1 回目に listStyleIds で解決した後は、キャッシュに当たる定型セリフでエンジンを起動しない", async () => {
    const { service, calls } = setup({ styleIds: { ok: true, value: [7, 8] } });

    const first = await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));
    const second = await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));

    expect([first.voiceStatus, second.voiceStatus]).toEqual(["audio", "audio"]);
    expect(second.wav).toEqual(SYNTH_WAV);
    expect([calls.ensure, calls.listStyleIds, calls.synth, calls.cacheWrites]).toEqual([1, 1, 1, 1]);
  });

  it("話者スタイルが未設定で manifest が 0 件の時、2 回目以降の合成は、解決済みの話者スタイルを使い、listStyleIds を呼ばない", async () => {
    const { service, calls, synthRequests } = setup({ styleIds: { ok: true, value: [7, 8] } });

    await service.obtain(TEMPLATE, settingsWith({ speakerStyleId: null }));
    await service.obtain(TEMPLATE, settingsWith({ speakerStyleId: null }));

    expect(synthRequests.map((request) => request.speakerStyleId)).toEqual([7, 7]);
    expect([calls.listStyleIds, calls.ensure]).toEqual([1, 2]);
  });

  it("解決済みの話者スタイルは、読み上げエンジンのパスが変わると使わず、listStyleIds をもう一度引く", async () => {
    const { service, calls } = setup({ styleIds: { ok: true, value: [7, 8] } });
    await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));

    const changed = await service.obtain(FIXED, settingsWith({ speakerStyleId: null, enginePath: "/other/engine/run" }));
    const sameAgain = await service.obtain(FIXED, settingsWith({ speakerStyleId: null, enginePath: "/other/engine/run" }));

    expect([changed.voiceStatus, sameAgain.voiceStatus]).toEqual(["audio", "audio"]);
    expect([calls.listStyleIds, calls.ensure]).toEqual([2, 2]);
  });

  it("話者スタイルが設定されている時は、解決済みの話者スタイルより設定を優先する", async () => {
    const { service, synthRequests } = setup({ styleIds: { ok: true, value: [7, 8] } });
    await service.obtain(TEMPLATE, settingsWith({ speakerStyleId: null }));

    await service.obtain(TEMPLATE, settingsWith({ speakerStyleId: OTHER_STYLE }));

    expect(synthRequests.map((request) => request.speakerStyleId)).toEqual([7, OTHER_STYLE]);
  });

  it("listStyleIds が失敗した時は、話者スタイルを覚えず、次の呼び出しでもう一度聞く", async () => {
    const { service, calls } = setup({ styleIds: { ok: false, code: "tts-http-error" } });

    const first = await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));
    const second = await service.obtain(FIXED, settingsWith({ speakerStyleId: null }));

    expect([first.voiceStatus, second.voiceStatus]).toEqual(["unavailable", "unavailable"]);
    expect([calls.listStyleIds, calls.synth]).toEqual([2, 0]);
  });

  it.each([
    { name: "template", origin: "template" as const },
    { name: "injected", origin: "injected" as const },
  ])(
    "話者スタイルが未設定で manifest が 0 件の時、$name のセリフは同じテキストのキャッシュがあっても読まずに合成する",
    async ({ origin }) => {
      const { service, calls } = setup({ styleIds: { ok: true, value: [7, 8] } });
      await service.obtain(FIXED, settingsWith({ speakerStyleId: 7 }));

      const result = await service.obtain({ ...FIXED, origin, fixedLineId: null }, settingsWith({ speakerStyleId: null }));

      expect([result.voiceStatus, result.timeline]).toEqual(["audio", TIMELINE]);
      expect([calls.synth, calls.cacheWrites]).toEqual([2, 1]);
    },
  );
});
