import type { PhonemeTimeline, ResolvedLine, Settings, TtsEnginePort, VoiceFiles, VoiceStatus } from "../../contract/types";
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
  const findStored = async (line: ResolvedLine, speakerStyleId: number): Promise<Uint8Array | null> => {
    const manifest = await ports.files.manifest();
    const textSha256 = ports.sha256(line.text);
    const entry = manifest.entries.find(
      (item) => item.textSha256 === textSha256 && item.speakerStyleId === speakerStyleId,
    );
    const prebuilt = entry === undefined ? null : await ports.files.readPrebuilt(entry.file);
    return prebuilt ?? ports.files.readCache(cacheKey(line.text, speakerStyleId));
  };

  const resolveStyle = async (configured: number | null): Promise<number | null> => {
    if (configured !== null) return configured;
    const listed = await ports.engine.listStyleIds();
    return listed.ok ? (listed.value[0] ?? null) : null;
  };

  const synthesize = async (line: ResolvedLine, settings: Settings): Promise<VoiceResult> => {
    const ensured = await ports.lifecycle.ensureRunning(settings.voice.enginePath);
    if (!ensured.ok) return UNAVAILABLE;
    const speakerStyleId = await resolveStyle(settings.voice.speakerStyleId);
    if (speakerStyleId === null) return UNAVAILABLE;
    const synthesized = await ports.engine.synthesize({ text: line.text, speakerStyleId });
    ports.lifecycle.noteUse();
    if (!synthesized.ok) return UNAVAILABLE;
    if (line.origin === "fixed") await ports.files.writeCache(cacheKey(line.text, speakerStyleId), synthesized.value.wav);
    return audio(synthesized.value.wav, synthesized.value.timeline);
  };

  return {
    obtain: async (line, settings) => {
      if (!settings.voice.enabled) return MUTED;
      const configured = settings.voice.speakerStyleId;
      const stored = line.origin === "fixed" && configured !== null ? await findStored(line, configured) : null;
      return stored === null ? synthesize(line, settings) : audio(stored, null);
    },
  };
};
