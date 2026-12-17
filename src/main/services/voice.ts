import { IRODORI } from "../../contract/types";
import type {
  PhonemeTimeline,
  ResolvedLine,
  Settings,
  TtsEngineId,
  TtsEnginePort,
  VoiceFiles,
  VoiceManifest,
  VoiceManifestEntry,
  VoiceStatus,
} from "../../contract/types";
import type { EngineLifecycle } from "./engine-lifecycle";

export interface VoiceEngine {
  readonly engine: TtsEnginePort;
  readonly lifecycle: EngineLifecycle;
}

export interface VoicePorts {
  readonly engines: Record<TtsEngineId, VoiceEngine>;
  readonly files: VoiceFiles;
  sha256(text: string): string;
}

export interface VoiceResult {
  readonly wav: Uint8Array | null;
  readonly timeline: PhonemeTimeline | null;
  readonly voiceStatus: VoiceStatus;
}

export interface VoiceService {
  obtain(line: ResolvedLine, settings: Settings): Promise<VoiceResult>;
  settingsChanged(prev: Settings, next: Settings): Promise<void>;
}

const MUTED: VoiceResult = { wav: null, timeline: null, voiceStatus: "muted" };
const UNAVAILABLE: VoiceResult = { wav: null, timeline: null, voiceStatus: "unavailable" };

const audio = (wav: Uint8Array, timeline: PhonemeTimeline | null): VoiceResult => ({
  wav,
  timeline,
  voiceStatus: "audio",
});

const irodoriStyleId = (settings: Settings): number =>
  settings.voice.irodori.voiceFilePath === "" ? IRODORI.styleNone : IRODORI.styleCustom;

const startPath = (settings: Settings): string => (settings.voice.engine === "irodori" ? "" : settings.voice.enginePath);

const irodoriChanged = (prev: Settings, next: Settings): boolean =>
  prev.voice.engine !== next.voice.engine ||
  prev.voice.irodori.binaryPath !== next.voice.irodori.binaryPath ||
  prev.voice.irodori.modelPath !== next.voice.irodori.modelPath ||
  prev.voice.irodori.voiceFilePath !== next.voice.irodori.voiceFilePath;

export const createVoiceService = (ports: VoicePorts): VoiceService => {
  const listedStyle: { current: { readonly enginePath: string; readonly styleId: number } | null } = { current: null };

  const rememberedStyle = (enginePath: string): number | null => {
    const remembered = listedStyle.current;
    return remembered !== null && remembered.enginePath === enginePath ? remembered.styleId : null;
  };

  const cacheKey = (settings: Settings, text: string, speakerStyleId: number): string =>
    settings.voice.engine === "irodori"
      ? `irodori:${ports.sha256(`${settings.voice.irodori.modelPath}\n${settings.voice.irodori.voiceFilePath}`)}:${text}`
      : `${speakerStyleId}:${text}`;

  const findStored = async (
    line: ResolvedLine,
    entries: readonly VoiceManifestEntry[],
    settings: Settings,
    speakerStyleId: number,
  ): Promise<Uint8Array | null> => {
    const textSha256 = ports.sha256(line.text);
    const entry = entries.find((item) => item.textSha256 === textSha256 && item.speakerStyleId === speakerStyleId);
    const prebuilt = entry === undefined ? null : await ports.files.readPrebuilt(entry.file);
    return prebuilt ?? ports.files.readCache(cacheKey(settings, line.text, speakerStyleId));
  };

  const firstListedStyle = async (engine: TtsEnginePort, enginePath: string): Promise<number | null> => {
    const listed = await engine.listStyleIds();
    const first = listed.ok ? (listed.value[0] ?? null) : null;
    listedStyle.current = first === null ? null : { enginePath, styleId: first };
    return first;
  };

  const synthesize = async (
    line: ResolvedLine,
    settings: Settings,
    resolvedStyleId: number | null,
  ): Promise<VoiceResult> => {
    const { engine, lifecycle } = ports.engines[settings.voice.engine];
    const ensured = await lifecycle.ensureRunning(startPath(settings));
    if (!ensured.ok) return UNAVAILABLE;
    const speakerStyleId = resolvedStyleId ?? (await firstListedStyle(engine, settings.voice.enginePath));
    if (speakerStyleId === null) return UNAVAILABLE;
    const cached =
      resolvedStyleId === null && line.origin === "fixed"
        ? await ports.files.readCache(cacheKey(settings, line.text, speakerStyleId))
        : null;
    if (cached !== null) return audio(cached, null);
    const synthesized = await engine.synthesize({ text: line.text, speakerStyleId });
    lifecycle.noteUse();
    if (!synthesized.ok) return UNAVAILABLE;
    if (line.origin === "fixed") {
      await ports.files.writeCache(cacheKey(settings, line.text, speakerStyleId), synthesized.value.wav);
    }
    return audio(synthesized.value.wav, synthesized.value.timeline);
  };

  const usableEntries = (manifest: VoiceManifest, settings: Settings): readonly VoiceManifestEntry[] =>
    manifest.engine === settings.voice.engine ? manifest.entries : [];

  const resolveStyleId = (settings: Settings, entries: readonly VoiceManifestEntry[]): number | null =>
    settings.voice.engine === "irodori"
      ? irodoriStyleId(settings)
      : (settings.voice.speakerStyleId ?? entries[0]?.speakerStyleId ?? rememberedStyle(settings.voice.enginePath));

  return {
    obtain: async (line, settings) => {
      if (!settings.voice.enabled) return MUTED;
      const entries = usableEntries(await ports.files.manifest(), settings);
      const speakerStyleId = resolveStyleId(settings, entries);
      const stored =
        line.origin === "fixed" && speakerStyleId !== null
          ? await findStored(line, entries, settings, speakerStyleId)
          : null;
      return stored === null ? synthesize(line, settings, speakerStyleId) : audio(stored, null);
    },
    settingsChanged: (prev, next) =>
      irodoriChanged(prev, next) ? ports.engines.irodori.lifecycle.stop() : Promise.resolve(),
  };
};
