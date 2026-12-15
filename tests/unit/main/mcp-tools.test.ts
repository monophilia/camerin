import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE, ORCA_CLI, ORCA_LINK } from "../../../src/contract/types";
import type { AppStatus, NoticeKind, OrcaChat, SpeechPayload, SpeechTrigger, StoreData } from "../../../src/contract/types";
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

const CHAT: OrcaChat = { id: "c1", title: "相談", state: "active", isHome: true, summary: null, lastActivityAt: "2026-12-15T09:00:00+09:00" };

const STORED: StoreData = {
  ...EMPTY_STORE,
  settings: { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, enginePath: ENGINE_PATH } },
  orca: { ...EMPTY_STORE.orca, chats: [CHAT] },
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

const queueMessage = async (store: Awaited<ReturnType<typeof setup>>["store"]) =>
  store.internal({ op: "outbox.chat", chatId: "c1", text: "お願いします" });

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

  it("tm-mcp-cli-prefix: ask_question の id が cli: で始まると store-invalid-input で、質問は足されず、知らせも出さない", async () => {
    const { store, handlers, announced, attention } = await setup();

    const result = await handlers.ask_question({
      id: `${ORCA_CLI.questionIdPrefix}7:e2:0`,
      itemNumber: 7,
      text: "進めてよいですか",
      options: [{ label: "はい", detail: null }],
      recommended: null,
      multi: false,
      allowFreeText: false,
    });

    expect(result).toEqual({ ok: false, code: "store-invalid-input" });
    expect([store.snapshot().orca.questions, attention, announced]).toEqual([[], [], []]);
  });

  it("ts-tools-outbox: アプリで積んだチャットのメッセージを pull_outbox で回収し、ack_outbox で受領すると、次の回収には出ない", async () => {
    const { store, handlers } = await setup(STORED);
    await queueMessage(store);

    const pulled = await handlers.pull_outbox({ limit: 10 });
    const acked = await handlers.ack_outbox({ ids: pulled.ok ? pulled.value.entries.map((entry) => entry.id) : [] });
    const again = await handlers.pull_outbox({ limit: 10 });

    expect([pulled.ok && pulled.value.entries.map((entry) => entry.kind), acked, again.ok && again.value.entries.length]).toEqual([
      ["message"],
      { ok: true, value: { acked: 1 } },
      0,
    ]);
  });

  it("ts-tools-secret: get_status・heartbeat・pull_outbox の結果の全体に、トークンと設定の値が含まれない", async () => {
    const { store, handlers } = await setup(STORED);
    await queueMessage(store);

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
