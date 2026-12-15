import type {
  PhonemeTimeline,
  ResolvedLine,
  Settings,
  TtsEnginePort,
  VoiceFiles,
  VoiceManifest,
  VoiceStatus,
} from "../../contract/types";
import type { EngineLifecycle } from "./engine-lifecycle";

export interface VoicePorts {
  readonly engine: TtsEnginePort;
  readonly lifecycle: EngineLifecycle;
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
}

const MUTED: VoiceResult = { wav: null, timeline: null, voiceStatus: "muted" };
const UNAVAILABLE: VoiceResult = { wav: null, timeline: null, voiceStatus: "unavailable" };

const audio = (wav: Uint8Array, timeline: PhonemeTimeline | null): VoiceResult => ({
  wav,
  timeline,
  voiceStatus: "audio",
});

const cacheKey = (text: string, speakerStyleId: number): string => `${speakerStyleId}:${text}`;

export const createVoiceService = (ports: VoicePorts): VoiceService => {
  const listedStyle: { current: { readonly enginePath: string; readonly styleId: number } | null } = { current: null };

  const rememberedStyle = (enginePath: string): number | null => {
    const remembered = listedStyle.current;
    return remembered !== null && remembered.enginePath === enginePath ? remembered.styleId : null;
  };

  const findStored = async (
    line: ResolvedLine,
    manifest: VoiceManifest,
    speakerStyleId: number,
  ): Promise<Uint8Array | null> => {
    const textSha256 = ports.sha256(line.text);
    const entry = manifest.entries.find(
      (item) => item.textSha256 === textSha256 && item.speakerStyleId === speakerStyleId,
    );
    const prebuilt = entry === undefined ? null : await ports.files.readPrebuilt(entry.file);
    return prebuilt ?? ports.files.readCache(cacheKey(line.text, speakerStyleId));
  };

  const firstListedStyle = async (enginePath: string): Promise<number | null> => {
    const listed = await ports.engine.listStyleIds();
    const first = listed.ok ? (listed.value[0] ?? null) : null;
    listedStyle.current = first === null ? null : { enginePath, styleId: first };
    return first;
  };

  const synthesize = async (
    line: ResolvedLine,
    settings: Settings,
    resolvedStyleId: number | null,
  ): Promise<VoiceResult> => {
    const ensured = await ports.lifecycle.ensureRunning(settings.voice.enginePath);
    if (!ensured.ok) return UNAVAILABLE;
    const speakerStyleId = resolvedStyleId ?? (await firstListedStyle(settings.voice.enginePath));
    if (speakerStyleId === null) return UNAVAILABLE;
    const cached =
      resolvedStyleId === null && line.origin === "fixed"
        ? await ports.files.readCache(cacheKey(line.text, speakerStyleId))
        : null;
    if (cached !== null) return audio(cached, null);
    const synthesized = await ports.engine.synthesize({ text: line.text, speakerStyleId });
    ports.lifecycle.noteUse();
    if (!synthesized.ok) return UNAVAILABLE;
    if (line.origin === "fixed") await ports.files.writeCache(cacheKey(line.text, speakerStyleId), synthesized.value.wav);
    return audio(synthesized.value.wav, synthesized.value.timeline);
  };

  return {
    obtain: async (line, settings) => {
      if (!settings.voice.enabled) return MUTED;
      const manifest = await ports.files.manifest();
      const speakerStyleId =
        settings.voice.speakerStyleId ??
        manifest.entries[0]?.speakerStyleId ??
        rememberedStyle(settings.voice.enginePath);
      const stored =
        line.origin === "fixed" && speakerStyleId !== null ? await findStored(line, manifest, speakerStyleId) : null;
      return stored === null ? synthesize(line, settings, speakerStyleId) : audio(stored, null);
    },
  };
};
