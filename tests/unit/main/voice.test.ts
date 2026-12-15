import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { ASSET_PATHS, DEFAULT_SETTINGS, FIXED_LINES, IRODORI } from "../../../src/contract/types";
import type {
  EngineOwnership,
  Json,
  PhonemeTimeline,
  ResolvedLine,
  Result,
  Settings,
  TtsEngineId,
  TtsEnginePort,
  TtsFailure,
  TtsSynthesis,
  VoiceFiles,
  VoiceManifestEntry,
} from "../../../src/contract/types";
import { createVoiceFiles } from "../../../src/main/adapters/voice-files";
import type { EngineLifecycle } from "../../../src/main/services/engine-lifecycle";
import { createVoiceService } from "../../../src/main/services/voice";
import type { VoiceEngine } from "../../../src/main/services/voice";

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

const UNAVAILABLE = { wav: null, timeline: null, voiceStatus: "unavailable" } as const;

const settingsWith = (voice: Partial<Settings["voice"]> = {}): Settings => ({
  ...DEFAULT_SETTINGS,
  voice: { ...DEFAULT_SETTINGS.voice, speakerStyleId: STYLE, ...voice },
});

const irodoriSettings = (
  irodori: Partial<Settings["voice"]["irodori"]> = {},
  voice: Partial<Settings["voice"]> = {},
): Settings =>
  settingsWith({ engine: "irodori", irodori: { ...DEFAULT_SETTINGS.voice.irodori, ...irodori }, ...voice });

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

type SynthRequest = { readonly text: string; readonly speakerStyleId: number };

const newCalls = () => ({ ensure: 0, noteUse: 0, synth: 0, cacheWrites: 0, listStyleIds: 0, stop: 0, ensurePaths: [] as string[] });

const setup = (
  overrides: Partial<Scenario> = {},
  realFiles: VoiceFiles | null = null,
  irodoriOverrides: Partial<Scenario> = {},
  manifestEngine: TtsEngineId = "aivis",
) => {
  const scenario: Scenario = { ...BASE_SCENARIO, ...overrides };
  const irodoriScenario: Scenario = { ...BASE_SCENARIO, ...irodoriOverrides };
  const calls = newCalls();
  const irodoriCalls = newCalls();
  const synthRequests: SynthRequest[] = [];
  const irodoriRequests: SynthRequest[] = [];
  const used: TtsEngineId[] = [];
  const labels: string[] = [];
  const state = { label: "" };
  const cache = new Map<string, Uint8Array>();

  const engineSet = (
    id: TtsEngineId,
    chosen: Scenario,
    record: ReturnType<typeof newCalls>,
    requests: SynthRequest[],
  ): VoiceEngine => {
    const engine: TtsEnginePort = {
      id,
      health: async () => true,
      listStyleIds: async () => {
        record.listStyleIds += 1;
        return chosen.styleIds;
      },
      synthesize: async (request) => {
        record.synth += 1;
        requests.push(request);
        used.push(id);
        labels.push(state.label);
        return chosen.synthesis;
      },
    };
    const lifecycle: EngineLifecycle = {
      ensureRunning: async (path) => {
        record.ensure += 1;
        record.ensurePaths.push(path);
        return chosen.ensure;
      },
      noteUse: () => {
        record.noteUse += 1;
      },
      stop: async () => {
        record.stop += 1;
      },
      shutdown: async () => undefined,
      ownership: () => "owned",
    };
    return { engine, lifecycle };
  };
  const files: VoiceFiles = realFiles ?? {
    manifest: async () => ({ version: 1, engine: manifestEngine, entries: scenario.manifest }),
    readPrebuilt: async (file) => scenario.prebuiltFiles[file] ?? null,
    readCache: async (key) => cache.get(key) ?? null,
    writeCache: async (key, wav) => {
      calls.cacheWrites += 1;
      cache.set(key, wav);
    },
  };
  const engines = {
    aivis: engineSet("aivis", scenario, calls, synthRequests),
    irodori: engineSet("irodori", irodoriScenario, irodoriCalls, irodoriRequests),
  };

  return {
    service: createVoiceService({ engines, files, sha256 }),
    cacheKeys: () => [...cache.keys()],
    calls,
    synthRequests,
    irodori: { calls: irodoriCalls, requests: irodoriRequests },
    used,
    labels,
    state,
  };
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

  it("tm-voice-engine-select: voice.engine が irodori なら irodori のエンジンで合成し、aivis なら aivis で合成する。起動に渡すパスは、aivis は enginePath、irodori は空文字", async () => {
    const { service, used, calls, irodori } = setup();

    await service.obtain(TEMPLATE, irodoriSettings());
    await service.obtain(TEMPLATE, settingsWith({ engine: "aivis", enginePath: "/aivis/run" }));

    expect(used).toEqual(["irodori", "aivis"]);
    expect([irodori.calls.ensurePaths, calls.ensurePaths]).toEqual([[""], ["/aivis/run"]]);
  });

  it("tm-voice-irodori-style: irodori の話者は、声のファイルが在れば 1、無ければ 0 で、voice.speakerStyleId（aivis 用の値）を使わず、listStyleIds も引かない", async () => {
    const { service, irodori } = setup();

    await service.obtain(TEMPLATE, irodoriSettings({ voiceFilePath: "/a.voice.gguf" }, { speakerStyleId: STYLE }));
    await service.obtain(TEMPLATE, irodoriSettings({ voiceFilePath: "" }, { speakerStyleId: STYLE }));

    const styles = irodori.requests.map((request) => request.speakerStyleId);
    expect(styles).toEqual([1, 0]);
    expect(irodori.calls.listStyleIds).toBe(0);
  });

  it("tm-voice-cache-per-engine: aivis で合成してキャッシュした定型セリフは、irodori に替えると使われず合成し直す。声のファイルを替えた時と、モデルのパスを替えた時も合成し直し、同じ設定なら使う", async () => {
    const { service, state, labels } = setup();
    const labelOf = (settings: Settings): string =>
      settings.voice.engine === "irodori"
        ? `irodori:${settings.voice.irodori.modelPath}:${settings.voice.irodori.voiceFilePath}`
        : "aivis";
    const variants = [
      settingsWith({ engine: "aivis" }),
      irodoriSettings({ modelPath: "m1", voiceFilePath: "/a.voice.gguf" }),
      irodoriSettings({ modelPath: "m1", voiceFilePath: "/b.voice.gguf" }),
      irodoriSettings({ modelPath: "m2", voiceFilePath: "/b.voice.gguf" }),
    ];

    for (const settings of variants) {
      state.label = labelOf(settings);
      await service.obtain(FIXED, settings);
    }
    const synthCalls = [...labels];
    for (const settings of variants) {
      state.label = labelOf(settings);
      await service.obtain(FIXED, settings);
    }

    expect(synthCalls).toEqual(["aivis", "irodori:m1:/a.voice.gguf", "irodori:m1:/b.voice.gguf", "irodori:m2:/b.voice.gguf"]);
    expect(labels).toEqual(synthCalls);
  });

  it("ts-voice-cache-key: キャッシュの鍵は、aivis は 話者の番号:本文、irodori は irodori:（モデルのパス + 改行 + 声のファイルのパス）の SHA-256:本文。パスが空なら空文字で組む", async () => {
    const { service, cacheKeys } = setup();

    await service.obtain(FIXED, settingsWith({ engine: "aivis" }));
    await service.obtain(FIXED, irodoriSettings({ modelPath: "/m/x.gguf", voiceFilePath: "/v/x.voice.gguf" }));
    await service.obtain(FIXED, irodoriSettings());

    expect(cacheKeys()).toEqual([
      `${STYLE}:${FIXED.text}`,
      `irodori:${sha256("/m/x.gguf\n/v/x.voice.gguf")}:${FIXED.text}`,
      `irodori:${sha256("\n")}:${FIXED.text}`,
    ]);
  });

  it.each([
    {
      name: "起動が tts-engine-missing",
      irodoriOverrides: { ensure: { ok: false, code: "tts-engine-missing" } } satisfies Partial<Scenario>,
    },
    {
      name: "起動が tts-worker-failed",
      irodoriOverrides: { ensure: { ok: false, code: "tts-worker-failed" } } satisfies Partial<Scenario>,
    },
    {
      name: "合成が tts-worker-failed",
      irodoriOverrides: { synthesis: { ok: false, code: "tts-worker-failed" } } satisfies Partial<Scenario>,
    },
  ])("tm-voice-unavailable: irodori の $name の時は、音声なしの unavailable で返し、キャッシュに書かない", async ({ irodoriOverrides }) => {
    const { service, calls } = setup({}, null, irodoriOverrides);

    const results = [await service.obtain(TEMPLATE, irodoriSettings()), await service.obtain(FIXED, irodoriSettings())];

    expect(results).toEqual([UNAVAILABLE, UNAVAILABLE]);
    expect(calls.cacheWrites).toBe(0);
  });

  it("tm-voice-settings-stop: voice.irodori の声のファイル・実行ファイル・モデルのパスか、voice.engine が変わると irodori のエンジンを止め、音量だけの変化では止めない。aivis のエンジンは止めない", async () => {
    const { service, calls, irodori } = setup();
    const base = irodoriSettings({ binaryPath: "/bin/a", modelPath: "/m/a", voiceFilePath: "/v/a" });
    const changes: readonly Settings[] = [
      irodoriSettings({ binaryPath: "/bin/a", modelPath: "/m/a", voiceFilePath: "/v/b" }),
      irodoriSettings({ binaryPath: "/bin/b", modelPath: "/m/a", voiceFilePath: "/v/b" }),
      irodoriSettings({ binaryPath: "/bin/b", modelPath: "/m/b", voiceFilePath: "/v/b" }),
      settingsWith({ engine: "aivis", irodori: { binaryPath: "/bin/b", modelPath: "/m/b", voiceFilePath: "/v/b" } }),
      settingsWith({ engine: "aivis", volume: 0.1, irodori: { binaryPath: "/bin/b", modelPath: "/m/b", voiceFilePath: "/v/b" } }),
    ];
    const steps = [base, ...changes];
    const stops: number[] = [];

    for (const [index, next] of changes.entries()) {
      await service.settingsChanged(steps[index] ?? base, next);
      stops.push(irodori.calls.stop);
    }

    expect(stops).toEqual([1, 2, 3, 4, 4]);
    expect(calls.stop).toBe(0);
  });

  it.each([
    { name: "aivis を選んでいて manifest が irodori 用", selected: "aivis" as const, manifestEngine: "irodori" as const },
    { name: "irodori を選んでいて manifest が aivis 用", selected: "irodori" as const, manifestEngine: "aivis" as const },
  ])("ts-voice-manifest-engine: $name の時は、事前生成を使わずに合成する", async ({ selected, manifestEngine }) => {
    const style = selected === "irodori" ? IRODORI.styleNone : STYLE;
    const { service, used } = setup(
      { manifest: [entryFor(FIXED, style)], prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV } },
      null,
      {},
      manifestEngine,
    );

    const result = await service.obtain(FIXED, selected === "irodori" ? irodoriSettings() : settingsWith());

    expect(used).toEqual([selected]);
    expect(result.wav).toEqual(SYNTH_WAV);
  });

  it("ts-voice-manifest-engine: manifest の engine が irodori で irodori を選んでいる時は、エンジンを起動せずに事前生成の音声を返す", async () => {
    const { service, irodori } = setup(
      { manifest: [entryFor(FIXED, IRODORI.styleNone)], prebuiltFiles: { [PREBUILT_FILE]: PREBUILT_WAV } },
      null,
      {},
      "irodori",
    );

    const result = await service.obtain(FIXED, irodoriSettings());

    expect([result.voiceStatus, result.wav, irodori.calls.ensure]).toEqual(["audio", PREBUILT_WAV, 0]);
  });
});
