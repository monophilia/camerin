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

type Entry = { readonly payload: Promise<SpeechPayload | null>; readonly interrupts: boolean; readonly fixedText: string | null };

type Slot = { readonly entry: Entry };

export type SpeechSession = {
  request(trigger: SpeechTrigger): void;
  push(payload: SpeechPayload): void;
  play(payload: SpeechPayload): void;
  announce(text: string): void;
  tick(dtMs: number): void;
  speaking(): boolean;
  discard(): void;
  hold(): void;
  release(): void;
};

const INTERRUPTS: Readonly<Record<SpeechTrigger["kind"], boolean>> = {
  greeting: false,
  tap: true,
  "panel-open": true,
  "weather-open": true,
  "news-reaction": true,
  notice: false,
  "question-asked": false,
  "chat-replied": false,
  "voice-test": true,
};

export const createSpeechSession = (deps: SessionDeps): SpeechSession => {
  const current: { current: Slot | null } = { current: null };
  const playing: { current: Slot | null } = { current: null };
  const waiting: { current: readonly Entry[] } = { current: [] };
  const held = { current: false };
  const announced = { current: 0 };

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
    if (held.current || current.current !== null) return;
    const [next, ...rest] = waiting.current;
    if (next === undefined) return;
    waiting.current = rest;
    begin(next);
  };

  const enqueue = (entry: Entry): void => {
    waiting.current = [...waiting.current, entry];
    pump();
  };

  const displace = (): void => {
    const displaced = current.current;
    const requeued = displaced !== null && playing.current !== displaced && !displaced.entry.interrupts;
    if (requeued) waiting.current = [displaced.entry, ...waiting.current];
    current.current = null;
    playing.current = null;
    deps.player.stop();
  };

  const interrupt = (entry: Entry): void => {
    displace();
    begin(entry);
  };

  const isPendingFixedText = (text: string): boolean =>
    [current.current?.entry, ...waiting.current].some((entry) => entry !== undefined && entry.fixedText === text);

  return {
    request: (trigger) => {
      if (!deps.canSpeak()) return;
      const interrupts = INTERRUPTS[trigger.kind];
      const place = interrupts && !held.current ? interrupt : enqueue;
      place({ payload: deps.fetchSpeech(trigger), interrupts, fixedText: null });
    },
    hold: () => {
      held.current = true;
      displace();
    },
    release: () => {
      held.current = false;
      pump();
    },
    push: (payload) => {
      if (!deps.canSpeak()) return;
      const fixedText = payload.origin === "fixed" ? payload.text : null;
      if (fixedText !== null && isPendingFixedText(fixedText)) return;
      enqueue({ payload: Promise.resolve(payload), interrupts: false, fixedText });
    },
    play: (payload) => {
      if (!deps.canSpeak()) return;
      const place = held.current ? enqueue : interrupt;
      place({ payload: Promise.resolve(payload), interrupts: true, fixedText: null });
    },
    announce: (text) => {
      if (!deps.canSpeak()) return;
      announced.current += 1;
      const payload: SpeechPayload = {
        utteranceId: `announce-${announced.current}`,
        text,
        expression: "neutral",
        origin: "fixed",
        wav: null,
        timeline: null,
        voiceStatus: "muted",
      };
      const place = held.current ? enqueue : interrupt;
      place({ payload: Promise.resolve(payload), interrupts: true, fixedText: null });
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
