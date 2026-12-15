import type { SpeechPayload, SpeechTrigger } from "../../contract/types";

type Player = {
  play(payload: SpeechPayload): Promise<void>;
  tick(dtMs: number): void;
  speaking(): boolean;
  stop(): void;
};

type SessionDeps = {
  readonly player: Player;
  fetchSpeech(trigger: SpeechTrigger): Promise<SpeechPayload | null>;
  canSpeak(): boolean;
};

type Entry = { readonly payload: Promise<SpeechPayload | null> };

type Slot = { readonly entry: Entry };

export type SpeechSession = {
  request(trigger: SpeechTrigger): void;
  push(payload: SpeechPayload): void;
  tick(dtMs: number): void;
  speaking(): boolean;
  discard(): void;
};

const INTERRUPTS: Readonly<Record<SpeechTrigger["kind"], boolean>> = {
  greeting: false,
  tap: true,
  fall: true,
  "panel-open": true,
  "news-reaction": true,
  "request-created": true,
  "request-replied": false,
  "login-claimed": true,
  notice: false,
  "question-asked": false,
  "chat-replied": false,
};

export const createSpeechSession = (deps: SessionDeps): SpeechSession => {
  const current: { current: Slot | null } = { current: null };
  const playing: { current: Slot | null } = { current: null };
  const waiting: { current: readonly Entry[] } = { current: [] };

  const settle = (slot: Slot): void => {
    if (current.current !== slot) return;
    current.current = null;
    playing.current = null;
    pump();
  };

  const begin = (entry: Entry): void => {
    const slot: Slot = { entry };
    current.current = slot;
    playing.current = null;
    void entry.payload
      .then(async (payload) => {
        if (current.current !== slot) return;
        if (payload === null) {
          settle(slot);
          return;
        }
        await deps.player.play(payload);
        if (current.current === slot) playing.current = slot;
      })
      .catch(() => {
        settle(slot);
      });
  };

  const pump = (): void => {
    if (current.current !== null) return;
    const [next, ...rest] = waiting.current;
    if (next === undefined) return;
    waiting.current = rest;
    begin(next);
  };

  const enqueue = (entry: Entry): void => {
    waiting.current = [...waiting.current, entry];
    pump();
  };

  const interrupt = (entry: Entry): void => {
    const displaced = current.current;
    if (displaced !== null && playing.current !== displaced) waiting.current = [displaced.entry, ...waiting.current];
    deps.player.stop();
    begin(entry);
  };

  return {
    request: (trigger) => {
      if (!deps.canSpeak()) return;
      const place = INTERRUPTS[trigger.kind] ? interrupt : enqueue;
      place({ payload: deps.fetchSpeech(trigger) });
    },
    push: (payload) => {
      if (!deps.canSpeak()) return;
      enqueue({ payload: Promise.resolve(payload) });
    },
    tick: (dtMs) => {
      deps.player.tick(dtMs);
      const slot = current.current;
      if (slot !== null && playing.current === slot && !deps.player.speaking()) settle(slot);
    },
    speaking: () => current.current !== null,
    discard: () => {
      waiting.current = [];
      current.current = null;
      playing.current = null;
      deps.player.stop();
    },
  };
};
