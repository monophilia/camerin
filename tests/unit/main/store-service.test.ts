import { describe, expect, it } from "vitest";
import { EMPTY_STORE } from "../../../src/contract/types";
import type { OrcaCommand, Result, StoreData, StoreInternalOp, StoreMutation } from "../../../src/contract/types";
import { type StorePorts, createStoreService } from "../../../src/main/services/store-service";
import { isStoreData } from "../../../src/shared/guards/store";

const NOW_MS = new Date(2026, 11, 15, 10, 0, 0).getTime();

type ReadResult = Result<StoreData | null, "store-io">;

type Options = {
  readonly reads?: readonly ReadResult[];
  readonly failWrites?: readonly number[];
  readonly validate?: (store: StoreData) => boolean;
};

const MISSING: ReadResult = { ok: true, value: null };
const UNREADABLE: ReadResult = { ok: false, code: "store-io" };

const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

const harness = (
  options: Options = {},
): {
  readonly ports: StorePorts;
  readonly writes: StoreData[];
  readonly attempts: { current: number };
  readonly reads: { current: number };
} => {
  const writes: StoreData[] = [];
  const attempts = { current: 0 };
  const reads = { current: 0 };
  const ids = { current: 0 };
  const scripted = options.reads ?? [MISSING];
  const ports: StorePorts = {
    read: async () => {
      const result = scripted[Math.min(reads.current, scripted.length - 1)] ?? MISSING;
      reads.current += 1;
      return result;
    },
    write: async (store) => {
      attempts.current += 1;
      await nextTask();
      if (options.failWrites?.includes(attempts.current)) return { ok: false, code: "store-io" };
      writes.push(store);
      return { ok: true, value: true };
    },
    validate: options.validate ?? isStoreData,
    clock: { now: () => NOW_MS },
    newId: () => {
      ids.current += 1;
      return `id-${ids.current}`;
    },
  };
  return { ports, writes, attempts, reads };
};

const addSchedule = (title: string): StoreMutation => ({
  op: "schedule.add",
  date: "2026-12-15",
  time: "10:00",
  title,
  category: "私用",
});

const queueMessage: StoreInternalOp = { op: "outbox.chat", chatId: "c1", text: "お願いします" };

const notifyCommand: OrcaCommand = {
  tool: "notify",
  input: { kind: "info", title: "終わりました", body: null, itemNumber: null, speak: false },
};

const unwrap = <T>(result: Result<T, string>): T => {
  if (!result.ok) throw new Error(`ok を期待したが ${result.code}`);
  return result.value;
};

const titles = (store: StoreData): readonly string[] => store.schedule.map((item) => item.title);

const started = async (options: Options = {}) => {
  const { ports, writes, attempts, reads } = harness(options);
  const service = createStoreService(ports);
  const received: StoreData[] = [];
  service.onChange((store) => {
    received.push(store);
  });
  await service.load();
  return { service, writes, received, attempts, reads };
};

const STORED: StoreData = {
  ...EMPTY_STORE,
  schedule: [{ id: "s1", date: "2026-12-14", time: "09:00", title: "前日の予定", category: "私用", done: true }],
};

const WITH_CHAT: StoreData = {
  ...EMPTY_STORE,
  todos: [{ id: "t1", title: "牛乳を買う", memo: "", done: false, createdAt: "2026-12-15T09:00:00+09:00", sentAt: null }],
  orca: {
    ...EMPTY_STORE.orca,
    chats: [{ id: "c1", title: "相談", state: "active", isHome: true, summary: null, lastActivityAt: "2026-12-15T09:00:00+09:00" }],
  },
};

const startedWithChat = (options: Options = {}) => started({ ...options, reads: [{ ok: true, value: WITH_CHAT }] });

describe("store-service", () => {
  it("同時に出した 2 つの変更が順に当たり、両方が保存される", async () => {
    const { service, writes } = await started();

    const results = await Promise.all([service.mutate(addSchedule("朝会")), service.mutate(addSchedule("夕会"))]);

    expect(results.map((result) => result.ok)).toEqual([true, true]);
    expect(service.snapshot().schedule.length).toBe(2);
    expect(titles(service.snapshot())).toEqual(["朝会", "夕会"]);
    expect(writes.map(titles)).toEqual([["朝会"], ["朝会", "夕会"]]);
  });

  it("保存に失敗すると store-io を返し、メモリの保存データは更新前のまま", async () => {
    const { service, writes, received } = await started({ failWrites: [1] });

    const result = await service.mutate(addSchedule("朝会"));

    expect([result, service.snapshot().schedule.length]).toEqual([{ ok: false, code: "store-io" }, 0]);
    expect([writes, received]).toEqual([[], []]);
  });

  it("保存に失敗した更新の後ろに続く更新は、失敗した更新を含まない保存データに当たる", async () => {
    const { service, writes } = await started({ failWrites: [1] });

    const results = await Promise.all([service.mutate(addSchedule("朝会")), service.mutate(addSchedule("夕会"))]);

    expect(results.map((result) => (result.ok ? "ok" : result.code))).toEqual(["store-io", "ok"]);
    expect(titles(service.snapshot())).toEqual(["夕会"]);
    expect(writes.map(titles)).toEqual([["夕会"]]);
  });

  it("変更が成功すると、聞き手に新しい保存データが渡る", async () => {
    const { service, received } = await started();

    const result = await service.mutate(addSchedule("朝会"));

    expect(received.at(-1)?.schedule.length).toBe(1);
    expect(received).toEqual([unwrap(result)]);
    expect(received).toEqual([service.snapshot()]);
  });

  it("当てた結果が検査を通らない更新は store-invalid-input で、保存もメモリの更新もしない", async () => {
    const { service, writes, received } = await started({ validate: () => false });

    const result = await service.mutate(addSchedule("朝会"));

    expect([result, writes.length, service.snapshot().schedule.length]).toEqual([
      { ok: false, code: "store-invalid-input" },
      0,
      0,
    ]);
    expect(received).toEqual([]);
  });

  it("保存データが無ければ空の保存データで始まり、有れば読み込んだ保存データで始まる", async () => {
    const empty = await started();
    expect(empty.service.snapshot()).toEqual(EMPTY_STORE);

    const loaded = await started({ reads: [{ ok: true, value: STORED }] });
    expect(loaded.service.snapshot()).toEqual(STORED);
  });

  it("読み込みに失敗している間の操作は store-io を返し、保存先へ書き込まない", async () => {
    const { service, attempts, received } = await started({ reads: [UNREADABLE] });
    expect(service.snapshot()).toEqual(EMPTY_STORE);

    const results = [
      await service.mutate(addSchedule("朝会")),
      await service.internal(queueMessage),
      await service.command(notifyCommand),
      await service.pull(10),
      await service.ack([]),
    ];

    expect(results).toEqual(Array.from({ length: 5 }, () => ({ ok: false, code: "store-io" })));
    expect([attempts.current, received, service.snapshot()]).toEqual([0, [], EMPTY_STORE]);
  });

  it("読み込みに失敗した後に読めるようになると、読んだ保存データに操作が当たり、元のデータは上書きされない", async () => {
    const { service, writes, received, reads } = await started({ reads: [UNREADABLE, { ok: true, value: STORED }] });

    const result = await service.mutate(addSchedule("朝会"));

    expect(result.ok).toBe(true);
    expect(writes.map(titles)).toEqual([["前日の予定", "朝会"]]);
    expect(service.snapshot().schedule.length).toBe(2);
    expect(received.map(titles)).toEqual([["前日の予定"], ["前日の予定", "朝会"]]);

    unwrap(await service.mutate(addSchedule("夕会")));
    expect(reads.current).toBe(2);
  });

  it("読み込みに失敗した後に保存データが無いと分かると、空の保存データに操作が当たる", async () => {
    const { service, writes, reads } = await started({ reads: [UNREADABLE, MISSING] });

    const result = await service.mutate(addSchedule("朝会"));

    expect(result.ok).toBe(true);
    expect(writes.map(titles)).toEqual([["朝会"]]);
    expect(reads.current).toBe(2);
  });

  it("下位の判定の失敗はそのまま返り、保存も通知もしない", async () => {
    const { service, writes, received } = await started();

    const mutated = await service.mutate({ op: "schedule.toggle", id: "none" });
    const commanded = await service.command({ tool: "close_item", input: { number: 99, status: "done" } });

    expect([mutated, commanded]).toEqual([
      { ok: false, code: "store-not-found" },
      { ok: false, code: "store-not-found" },
    ]);
    expect([writes, received, service.snapshot()]).toEqual([[], [], EMPTY_STORE]);
  });

  it("Orca からの命令の結果が保存され、聞き手に渡る", async () => {
    const { service, writes, received } = await started();

    const output = unwrap(await service.command(notifyCommand));

    expect(service.snapshot().orca.notices.map((notice) => ({ id: notice.id }))).toEqual([output]);
    expect([writes.at(-1), received.at(-1)]).toEqual([service.snapshot(), service.snapshot()]);
  });

  it("内部の操作の結果が保存され、聞き手に渡る", async () => {
    const { service, writes, received } = await startedWithChat();

    const marked = unwrap(await service.internal({ op: "todo.mark-sent", id: "t1" }));
    const queued = unwrap(await service.internal(queueMessage));

    expect([marked.todos[0]?.sentAt, queued.orca.outbox.map((entry) => entry.kind)]).toEqual([new Date(NOW_MS).toISOString(), ["message"]]);
    expect([writes.at(-1), received.at(-1)]).toEqual([service.snapshot(), service.snapshot()]);
    expect(received.length).toBe(2);
  });

  it("内部の操作の失敗はそのまま返り、保存も通知もしない", async () => {
    const { service, writes, received } = await startedWithChat();

    const results = [
      await service.internal({ op: "todo.mark-sent", id: "none" }),
      await service.internal({ op: "outbox.chat", chatId: "none", text: "お願いします" }),
      await service.internal({ op: "question.mark-answered", questionId: "none" }),
    ];

    expect(results.map((result) => (result.ok ? "ok" : result.code))).toEqual(["store-not-found", "store-not-found", "store-not-found"]);
    expect([writes, received, service.snapshot()]).toEqual([[], [], WITH_CHAT]);
  });

  it("回収キューの取り出しと受領が保存される", async () => {
    const { service, writes } = await startedWithChat();
    unwrap(await service.internal(queueMessage));

    const pulled = unwrap(await service.pull(10));
    expect(pulled.map((entry) => entry.state)).toEqual(["pulled"]);
    expect(writes.at(-1)?.orca.outbox.map((entry) => entry.state)).toEqual(["pulled"]);

    const acked = unwrap(await service.ack(pulled.map((entry) => entry.id)));
    expect(acked).toBe(1);
    expect(writes.at(-1)?.orca.outbox.map((entry) => entry.state)).toEqual(["acked"]);
    expect(service.snapshot()).toEqual(writes.at(-1));
  });

  it("取り出す対象が無い pull は、成功の結果（0 件）を返し、保存も聞き手への通知もしない", async () => {
    const { service, attempts, received } = await started();

    const result = await service.pull(10);

    expect(result).toEqual({ ok: true, value: [] });
    expect([attempts.current, received]).toEqual([0, []]);
  });

  it("取り出し済みの項目だけが残る pull は、同じ項目を返し、保存も聞き手への通知もしない", async () => {
    const { service, attempts, received } = await startedWithChat();
    unwrap(await service.internal(queueMessage));
    const first = unwrap(await service.pull(10));
    const writtenBefore = attempts.current;
    const notifiedBefore = received.length;

    const again = unwrap(await service.pull(10));

    expect(again).toEqual(first);
    expect([attempts.current, received.length]).toEqual([writtenBefore, notifiedBefore]);
  });

  it.each([
    { name: "outbox に無い id", ids: ["no-such-id"] },
    { name: "空の id の並び", ids: [] },
  ])("受領が 0 件になる ack（$name）は、成功の結果（0）を返し、保存も聞き手への通知もしない", async ({ ids }) => {
    const { service, attempts, received } = await startedWithChat();
    unwrap(await service.internal(queueMessage));
    const writtenBefore = attempts.current;
    const notifiedBefore = received.length;

    const result = await service.ack(ids);

    expect(result).toEqual({ ok: true, value: 0 });
    expect([attempts.current, received.length]).toEqual([writtenBefore, notifiedBefore]);
  });

  it("受領済みの項目への ack は、成功の結果（0）を返し、保存も聞き手への通知もしない", async () => {
    const { service, attempts, received } = await startedWithChat();
    unwrap(await service.internal(queueMessage));
    const pulled = unwrap(await service.pull(10));
    unwrap(await service.ack(pulled.map((entry) => entry.id)));
    const writtenBefore = attempts.current;
    const notifiedBefore = received.length;

    const result = await service.ack(pulled.map((entry) => entry.id));

    expect(result).toEqual({ ok: true, value: 0 });
    expect([attempts.current, received.length]).toEqual([writtenBefore, notifiedBefore]);
  });
});
