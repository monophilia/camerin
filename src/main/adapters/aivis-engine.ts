import { TTS } from "../../contract/types";
import type { Json, Result, TtsEnginePort, TtsFailure } from "../../contract/types";
import { isFiniteNumber, listOf, shape } from "../../shared/guards/primitives";

type Style = { readonly id: number };
type Speaker = { readonly styles: readonly Style[] };

const isSpeakers = listOf(shape<Speaker>({ styles: listOf(shape<Style>({ id: isFiniteNumber })) }));

export const createAivisEngine = (baseUrl: string, requestTimeoutMs: number): TtsEnginePort => {
  const request = async <T>(
    path: string,
    params: Readonly<Record<string, string>>,
    init: RequestInit,
    read: (response: Response) => Promise<T>,
  ): Promise<Result<T, TtsFailure>> => {
    const signal = AbortSignal.timeout(requestTimeoutMs);
    try {
      const response = await fetch(new URL(`${path}?${new URLSearchParams(params).toString()}`, baseUrl), { ...init, signal });
      if (!response.ok) {
        await response.body?.cancel();
        return { ok: false, code: "tts-http-error" };
      }
      return { ok: true, value: await read(response) };
    } catch {
      return { ok: false, code: signal.aborted ? "tts-timeout" : "tts-http-error" };
    }
  };

  return {
    id: "aivis",
    health: async () => (await request("/version", {}, { method: "GET" }, (response) => response.text())).ok,
    listStyleIds: async () => {
      const speakers = await request("/speakers", {}, { method: "GET" }, async (response): Promise<Json> => response.json());
      if (!speakers.ok) return speakers;
      return isSpeakers(speakers.value)
        ? { ok: true, value: speakers.value.flatMap((speaker) => speaker.styles.map((style) => style.id)) }
        : { ok: false, code: "tts-http-error" };
    },
    synthesize: async ({ text, speakerStyleId }) => {
      if (text.length > TTS.maxTextChars) return { ok: false, code: "tts-text-too-long" };
      const speaker = String(speakerStyleId);
      const query = await request("/audio_query", { text, speaker }, { method: "POST" }, (response) => response.text());
      if (!query.ok) return query;
      const synthesis = await request(
        "/synthesis",
        { speaker },
        { method: "POST", headers: { "content-type": "application/json" }, body: query.value },
        async (response) => new Uint8Array(await response.arrayBuffer()),
      );
      return synthesis.ok ? { ok: true, value: { wav: synthesis.value, timeline: null } } : synthesis;
    },
  };
};
