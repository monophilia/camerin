import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE, ORCA_LINK } from "../../../src/contract/types";
import type {
  AppStatus,
  NoticeKind,
  SpeechPayload,
  SpeechTrigger,
  StoreData,
  StoreMutation,
} from "../../../src/contract/types";
import { createMcpToolHandlers } from "../../../src/main/services/mcp-tools";
import type { SpeechService } from "../../../src/main/services/speech";
import { createStoreService } from "../../../src/main/services/store-service";
import { isStoreData } from "../../../src/shared/guards/store";

const NOW_MS = new Date(2026, 11, 15, 10, 0, 0).getTime();
const TOKEN = "mcp-token-0123456789abcdef";
const ENGINE_PATH = "/opt/voice-engine/bin";

const PAYLOAD: SpeechPayload = {
  utteranceId: "u1",
  text: "",
  expression: "neutral",
  origin: "injected",
  wav: null,
  timeline: null,
  voiceStatus: "muted",
};

const STATUS: AppStatus = {
  mode: "manual",
  link: "connected",
  openSchedule: 0,
  pendingOutbox: 1,
  openQuestions: 0,
  queuedLines: 0,
};

const STORED: StoreData = {
  ...EMPTY_STORE,
  settings: { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, enginePath: ENGINE_PATH } },
};

const createRequest: StoreMutation = {
  op: "request.create",
  title: "ロゴの調整",
  kind: "デザイン",
  priority: "高",
  detail: "余白を広げる",
  chatId: null,
};

const setup = async (stored: StoreData = EMPTY_STORE) => {
  const ids = { count: 0 };
  const announced: SpeechTrigger[] = [];
  const attention: [NoticeKind, string][] = [];
  const store = createStoreService({
    read: async () => ({ ok: true, value: stored }),
    write: async () => ({ ok: true, value: true }),
    validate: isStoreData,
    clock: { now: () => NOW_MS },
    newId: () => {
      ids.count += 1;
      return `id-${ids.count}`;
    },
  });
  await store.load();
  const speech: SpeechService = {
    request: async () => PAYLOAD,
    inject: () => ({ ok: true, value: "played" }),
    announce: (trigger) => {
      announced.push(trigger);
      return "played";
    },
    flush: () => undefined,
    queued: () => 0,
    setWeather: () => undefined,
  };
  const handlers = createMcpToolHandlers({
    store,
    speech,
    status: () => STATUS,
    onAttention: (kind, title) => {
      attention.push([kind, title]);
    },
  });
  return { store, handlers, announced, attention };
};

describe("mcp-tools", () => {
  it("ts-tools-notify: notify は通知を保存し、注意の通知を呼び、speak が true なら知らせる", async () => {
    const { store, handlers, announced, attention } = await setup();

    await handlers.notify({ kind: "error", title: "ビルド", body: null, itemNumber: null, speak: true });

    expect([store.snapshot().orca.notices.length, attention, announced]).toEqual([
      1,
      [["error", "ビルド"]],
      [{ kind: "notice", noticeId: "id-1" }],
    ]);
  });

  it("ts-tools-notify: speak が false の notify は、通知を保存して注意の通知を呼ぶが、知らせを出さない", async () => {
    const { store, handlers, announced, attention } = await setup();

    await handlers.notify({ kind: "info", title: "完了", body: null, itemNumber: null, speak: false });

    expect([store.snapshot().orca.notices.length, attention, announced]).toEqual([1, [["info", "完了"]], []]);
  });

  it("ts-tools-question: ask_question は質問を保存し、needs-you として注意の通知を呼び、知らせを出す", async () => {
    const { store, handlers, announced, attention } = await setup();

    await handlers.ask_question({
      id: "q1",
      itemNumber: null,
      text: "進めてよいですか",
      options: [
        { label: "はい", detail: null },
        { label: "いいえ", detail: null },
      ],
      recommended: 0,
      multi: false,
      allowFreeText: false,
    });

    expect([store.snapshot().orca.questions.map((q) => q.id), attention]).toEqual([
      ["q1"],
      [["needs-you", "進めてよいですか"]],
    ]);
    expect(announced).toEqual([{ kind: "question-asked", questionId: "q1" }]);
  });

  it("ts-tools-outbox: アプリで作った依頼を pull_outbox で回収し、ack_outbox で受領すると、次の回収には出ない", async () => {
    const { store, handlers } = await setup();
    await store.mutate(createRequest);

    const pulled = await handlers.pull_outbox({ limit: 10 });
    const acked = await handlers.ack_outbox({ ids: pulled.ok ? pulled.value.entries.map((entry) => entry.id) : [] });
    const again = await handlers.pull_outbox({ limit: 10 });

    expect([pulled.ok && pulled.value.entries.length, acked, again.ok && again.value.entries.length]).toEqual([
      1,
      { ok: true, value: { acked: 1 } },
      0,
    ]);
  });

  it("ts-tools-failure: 無い依頼への reply_request は store-not-found を返し、知らせを出さない", async () => {
    const { handlers, announced } = await setup();

    const result = await handlers.reply_request({ requestId: "none", text: "できました", done: true });

    expect([result, announced]).toEqual([{ ok: false, code: "store-not-found" }, []]);
  });

  it("ts-tools-secret: get_status・heartbeat・pull_outbox の結果の全体に、トークンと設定の値が含まれない", async () => {
    const { store, handlers } = await setup(STORED);
    await store.mutate(createRequest);

    const status = await handlers.get_status({});
    const heartbeat = await handlers.heartbeat({});
    const pulled = await handlers.pull_outbox({ limit: 10 });
    const outputs = [status, heartbeat, pulled];
    const text = JSON.stringify(outputs);

    expect(text.includes(TOKEN) || text.includes("enginePath") || text.includes(ENGINE_PATH)).toBe(false);
    expect([status, heartbeat, pulled.ok && pulled.value.entries.length]).toEqual([
      { ok: true, value: STATUS },
      {
        ok: true,
        value: {
          pendingOutbox: STATUS.pendingOutbox,
          openQuestions: STATUS.openQuestions,
          heartbeatHintMs: ORCA_LINK.heartbeatHintMs,
        },
      },
      1,
    ]);
  });
});
