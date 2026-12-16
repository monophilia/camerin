import { RELAY } from "../../contract/types";
import type { SpeechMeta, SpeechPayload } from "../../contract/types";

export type AudioCache = {
  toMeta(payload: SpeechPayload): SpeechMeta;
  get(utteranceId: string): Uint8Array | null;
};

type Held = { readonly wav: Uint8Array; readonly at: number };

export const createAudioCache = (deps: { max: number; ttlMs: number; now: () => number }): AudioCache => {
  const held = new Map<string, Held>();

  const dropExpired = (): void => {
    const now = deps.now();
    for (const [id, entry] of held) {
      if (now - entry.at > deps.ttlMs) held.delete(id);
    }
  };

  const dropOverflow = (): void => {
    for (const id of held.keys()) {
      if (held.size <= deps.max) return;
      held.delete(id);
    }
  };

  return {
    toMeta: ({ wav, ...rest }) => {
      dropExpired();
      if (wav === null) return { ...rest, audioPath: null };
      held.delete(rest.utteranceId);
      held.set(rest.utteranceId, { wav, at: deps.now() });
      dropOverflow();
      return { ...rest, audioPath: `${RELAY.apiPrefix}/speech/audio/${encodeURIComponent(rest.utteranceId)}` };
    },
    get: (utteranceId) => {
      dropExpired();
      return held.get(utteranceId)?.wav ?? null;
    },
  };
};
