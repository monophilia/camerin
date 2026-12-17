import { MCP } from "../../contract/types";
import type {
  Clock,
  Expression,
  FixedLineId,
  LineContext,
  OrcaLinkState,
  PresenceMode,
  ResolvedLine,
  Result,
  Settings,
  SpeakOutcome,
  SpeechPayload,
  SpeechTrigger,
  StoreData,
  WeatherView,
} from "../../contract/types";
import type { VoiceService } from "./voice";

export interface SpeechPorts {
  resolveLine(trigger: SpeechTrigger, context: LineContext): ResolvedLine;
  store(): StoreData;
  readonly voice: VoiceService;
  settings(): Settings;
  push(payload: SpeechPayload): void;
  mode(): PresenceMode;
  link(): OrcaLinkState;
  readonly clock: Clock;
  newId(): string;
}

export interface SpeechService {
  request(trigger: SpeechTrigger): Promise<SpeechPayload>;
  inject(text: string, expression: Expression): Result<SpeakOutcome, "mcp-queue-full">;
  announce(trigger: SpeechTrigger): SpeakOutcome;
  flush(): void;
  queued(): number;
  setWeather(view: WeatherView | null): void;
}

type QueuedLine = { readonly line: ResolvedLine; readonly queuedAt: number };

type RotationIndexes = { readonly tap: number };

export const createSpeechService = (ports: SpeechPorts): SpeechService => {
  const queueRef: { current: readonly QueuedLine[] } = { current: [] };
  const weatherRef: { current: WeatherView | null } = { current: null };
  const indexesRef: { current: RotationIndexes } = { current: { tap: 0 } };
  const deliveryRef: { current: Promise<void> } = { current: Promise.resolve() };
  const deliveringRef: { current: readonly FixedLineId[] } = { current: [] };

  const context = (): LineContext => ({
    hour: new Date(ports.clock.now()).getHours(),
    store: ports.store(),
    weather: weatherRef.current,
    tapIndex: indexesRef.current.tap,
    link: ports.link(),
  });

  const advanceIndexes = (trigger: SpeechTrigger): void => {
    if (trigger.kind === "tap") indexesRef.current = { tap: indexesRef.current.tap + 1 };
  };

  const toPayload = async (line: ResolvedLine): Promise<SpeechPayload> => {
    const voice = await ports.voice.obtain(line, ports.settings());
    return {
      utteranceId: ports.newId(),
      text: line.text,
      expression: line.expression,
      origin: line.origin,
      wav: voice.wav,
      timeline: voice.timeline,
      voiceStatus: voice.voiceStatus,
    };
  };

  const settleDelivering = (id: FixedLineId | null): void => {
    const index = id === null ? -1 : deliveringRef.current.indexOf(id);
    deliveringRef.current = index < 0 ? deliveringRef.current : deliveringRef.current.toSpliced(index, 1);
  };

  const deliver = (lines: readonly ResolvedLine[]): void => {
    for (const line of lines) {
      const id = line.fixedLineId;
      deliveringRef.current = id === null ? deliveringRef.current : [...deliveringRef.current, id];
      deliveryRef.current = deliveryRef.current
        .then(async () => {
          ports.push(await toPayload(line));
        })
        .catch(() => undefined)
        .then(() => {
          settleDelivering(id);
        });
    }
  };

  const prune = (): readonly QueuedLine[] => {
    const now = ports.clock.now();
    queueRef.current = queueRef.current.filter((entry) => now - entry.queuedAt <= MCP.injectedTtlMs);
    return queueRef.current;
  };

  const canPlayNow = (): boolean => ports.mode() === "manual" && ports.link() === "connected";

  const playNow = (...following: readonly ResolvedLine[]): void => {
    const held = prune().map((entry) => entry.line);
    queueRef.current = [];
    deliver([...held, ...following]);
  };

  const hold = (line: ResolvedLine): void => {
    const live = prune();
    const kept = live.slice(Math.max(0, live.length - (MCP.injectedQueueMax - 1)));
    queueRef.current = [...kept, { line, queuedAt: ports.clock.now() }];
  };

  const isHeldFixedLine = (line: ResolvedLine): boolean =>
    line.fixedLineId !== null && prune().some((entry) => entry.line.fixedLineId === line.fixedLineId);

  const isPendingFixedLine = (line: ResolvedLine): boolean =>
    isHeldFixedLine(line) || (line.fixedLineId !== null && deliveringRef.current.includes(line.fixedLineId));

  return {
    request: async (trigger) => {
      const line = ports.resolveLine(trigger, context());
      advanceIndexes(trigger);
      return toPayload(line);
    },
    inject: (text, expression) => {
      const line: ResolvedLine = { text, expression, origin: "injected", fixedLineId: null };
      if (canPlayNow()) {
        playNow(line);
        return { ok: true, value: "played" };
      }
      if (prune().length >= MCP.injectedQueueMax) return { ok: false, code: "mcp-queue-full" };
      hold(line);
      return { ok: true, value: "queued" };
    },
    announce: (trigger) => {
      const line = ports.resolveLine(trigger, context());
      if (canPlayNow()) {
        playNow(...(isPendingFixedLine(line) ? [] : [line]));
        return "played";
      }
      if (!isHeldFixedLine(line)) hold(line);
      return "queued";
    },
    flush: () => {
      if (canPlayNow()) playNow();
    },
    queued: () => prune().length,
    setWeather: (view) => {
      weatherRef.current = view;
    },
  };
};
