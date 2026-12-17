import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, EMPTY_STORE, UI_MESSAGES } from "../../../src/contract/types";
import type { ModelCatalog, ModelEntry, ModelRef, RelayFailure, Result, RoomApi, StageModelSource, StoreMutation } from "../../../src/contract/types";
import { createModelSession } from "../../../src/renderer/app/model-session";

type Gate<T> = { readonly promise: Promise<T>; readonly resolve: (value: T) => void };

type Script = {
  readonly list?: (callNo: number) => Promise<Result<ModelCatalog, RelayFailure>>;
  readonly load?: (source: StageModelSource, callNo: number) => Promise<boolean>;
  readonly setBackground?: (url: string) => void;
  readonly notify?: (text: string) => void;
  readonly onChange?: () => void;
};

const raise = (): void => {
  throw new Error("sync dep failed");
};

const DEFAULT_BACKGROUND_URL = "/assets/background/room_bg.jpg";

const userRef = (id: string): ModelRef => ({ source: "user", id });

const miniRef = userRef("mini-costume");
const brokenRef = userRef("broken-costume");
const missingImageRef = userRef("missing-image-costume");

const readyUser = (id: string): ModelEntry => ({
  ref: userRef(id),
  displayName: id,
  state: "ready",
  problem: null,
  rootUrl: `/assets/models/user/${id}/`,
  backgroundUrl: `/assets/models/user/${id}/room_bg.jpg`,
});

const defaultEntry: ModelEntry = {
  ref: DEFAULT_MODEL,
  displayName: "Violet Gothic",
  state: "ready",
  problem: null,
  rootUrl: "/assets/models/builtin/violet-gothic/",
  backgroundUrl: DEFAULT_BACKGROUND_URL,
};

const miniEntry = readyUser("mini-costume");
const entryA = readyUser("a");
const entryB = readyUser("b");
const entryX = readyUser("x");

const brokenEntry: ModelEntry = {
  ref: brokenRef,
  displayName: "Broken Costume",
  state: "invalid",
  problem: "clip-chain",
  rootUrl: "/assets/models/user/broken-costume/",
  backgroundUrl: DEFAULT_BACKGROUND_URL,
};

const missingImageEntry: ModelEntry = {
  ref: missingImageRef,
  displayName: "Missing Image Costume",
  state: "invalid",
  problem: "file-missing",
  rootUrl: "/assets/models/user/missing-image-costume/",
  backgroundUrl: DEFAULT_BACKGROUND_URL,
};

const catalog: ModelCatalog = {
  entries: [defaultEntry, miniEntry, brokenEntry, missingImageEntry, entryA, entryB, entryX],
  userDir: "/data/models",
};

const listed = (value: ModelCatalog): Result<ModelCatalog, RelayFailure> => ({ ok: true, value });

const listedLater = (pending: Promise<ModelCatalog>): Promise<Result<ModelCatalog, RelayFailure>> => pending.then(listed);

const gate = <T>(): Gate<T> => {
  const pending = { resolve: (_value: T): void => undefined };
  const promise = new Promise<T>((resolve) => {
    pending.resolve = resolve;
  });
  return { promise, resolve: (value) => pending.resolve(value) };
};

const never = (): Promise<boolean> => new Promise<boolean>(() => undefined);

const makeTrail = () => {
  const seen = new Set<string>();
  const waiters: { readonly key: string; readonly resolve: () => void }[] = [];
  return {
    mark: (key: string): void => {
      seen.add(key);
      for (const waiter of waiters.filter((candidate) => candidate.key === key)) waiter.resolve();
    },
    reached: (key: string): Promise<void> =>
      seen.has(key)
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            waiters.push({ key, resolve });
          }),
  };
};

const mount = (script: Script = {}) => {
  const trail = makeTrail();
  const loads: StageModelSource[] = [];
  const backgrounds: string[] = [];
  const notices: string[] = [];
  const mutations: StoreMutation[] = [];
  const counts = { list: 0, load: 0, change: 0, recovered: 0 };
  const api: Pick<RoomApi, "modelList" | "storeMutate"> = {
    modelList: () => {
      counts.list += 1;
      trail.mark(`list#${counts.list}`);
      return (script.list ?? (() => Promise.resolve(listed(catalog))))(counts.list);
    },
    storeMutate: (mutation) => {
      mutations.push(mutation);
      return Promise.resolve({ ok: true, value: EMPTY_STORE });
    },
  };
  const session = createModelSession({
    listModels: () => api.modelList(),
    load: (source) => {
      counts.load += 1;
      loads.push(source);
      trail.mark(`load#${counts.load}`);
      trail.mark(`load:${source.ref.id}`);
      return (script.load ?? (() => Promise.resolve(true)))(source, counts.load);
    },
    setBackground: (url) => {
      backgrounds.push(url);
      script.setBackground?.(url);
    },
    notify: (text) => {
      notices.push(text);
      script.notify?.(text);
    },
    onChange: () => {
      counts.change += 1;
      script.onChange?.();
    },
    onRecovered: () => {
      counts.recovered += 1;
    },
  });
  return {
    session,
    loads,
    backgrounds,
    notices,
    mutations,
    reached: trail.reached,
    loadedIds: (): readonly string[] => loads.map((source) => source.ref.id),
    loaded: (): readonly string[] => loads.map((source) => `${source.ref.source}:${source.ref.id}`),
    lastBackground: (): string | undefined => backgrounds.at(-1),
    activeId: (): string | undefined => session.active()?.entry.ref.id,
    listCalls: (): number => counts.list,
    changes: (): number => counts.change,
    recoveries: (): number => counts.recovered,
    clear: (): void => {
      loads.length = 0;
      backgrounds.length = 0;
      notices.length = 0;
    },
  };
};

const mountRunning = async (script: Script = {}, bootRef: ModelRef = DEFAULT_MODEL) => {
  const harness = mount(script);
  await harness.session.apply(bootRef, false);
  harness.clear();
  return harness;
};

describe("th-session-boot: 起動の apply", () => {
  it("一覧を取り、選んだ ready のモデルの source を load に渡し、背景を差し替え、知らせを出さない", async () => {
    const h = mount();

    const result = await h.session.apply(miniRef, false);

    expect([h.loaded(), h.lastBackground(), h.notices]).toEqual([["user:mini-costume"], miniEntry.backgroundUrl, []]);
    expect(h.loads).toEqual([{ ref: miniRef, rootUrl: miniEntry.rootUrl }]);
    expect([result, h.session.phase(), h.listCalls(), h.session.catalog()]).toEqual(["ok", "running", 1, catalog]);
    expect(h.session.active()).toEqual({ entry: miniEntry, requested: miniRef, problem: null });
  });
});

describe("th-session-boot: 同期の口の例外", () => {
  it.each([
    { name: "setBackground", script: { setBackground: raise }, requested: miniRef, activeId: "mini-costume" },
    { name: "notify", script: { notify: raise }, requested: brokenRef, activeId: "violet-gothic" },
    { name: "onChange", script: { onChange: raise }, requested: miniRef, activeId: "mini-costume" },
  ])("$name が throw しても apply は reject せず ok を返し、起動は running になり、active() は新しいモデルになる", async ({ script, requested, activeId }) => {
    const h = mount(script);

    const result = await h.session.apply(requested, false).then(
      (settled) => settled,
      () => "rejected",
    );

    expect([result, h.session.phase(), h.activeId()]).toEqual(["ok", "running", activeId]);
  });

  it("running の間の apply でも、onChange が throw して apply は reject しない", async () => {
    const armed = { on: false };
    const h = await mountRunning({ onChange: () => (armed.on ? raise() : undefined) });
    armed.on = true;

    const result = await h.session.apply(miniRef, false).then(
      (settled) => settled,
      () => "rejected",
    );

    expect([result, h.activeId(), h.lastBackground()]).toEqual(["ok", "mini-costume", miniEntry.backgroundUrl]);
  });
});

describe("th-session-fallback: running の間の既定への戻し", () => {
  it("選んだモデルが invalid なら既定のモデルを load し、知らせを 1 回出し、保存データを変える操作を送らない", async () => {
    const h = await mountRunning();

    const result = await h.session.apply(brokenRef, false);

    const loadedIds = h.loadedIds();
    const { notices, mutations } = h;
    expect([loadedIds, notices, mutations]).toEqual([["violet-gothic"], [UI_MESSAGES.modelFallback], []]);
    expect([result, h.lastBackground()]).toEqual(["ok", defaultEntry.backgroundUrl]);
    expect(h.session.active()).toEqual({ entry: defaultEntry, requested: brokenRef, problem: "clip-chain" });
  });

  it("選んだモデルの load が false なら既定のモデルを load し、problem は model-load-failed", async () => {
    const h = await mountRunning({ load: (source) => Promise.resolve(source.ref.id !== "mini-costume") });

    const result = await h.session.apply(miniRef, false);

    expect([result, h.loadedIds(), h.notices, h.mutations]).toEqual([
      "ok",
      ["mini-costume", "violet-gothic"],
      [UI_MESSAGES.modelFallback],
      [],
    ]);
    expect(h.session.active()).toEqual({ entry: defaultEntry, requested: miniRef, problem: "model-load-failed" });
    expect(h.lastBackground()).toBe(defaultEntry.backgroundUrl);
  });

  it("load が reject しても apply は reject せず、その load を失敗として既定へ戻す", async () => {
    const h = await mountRunning({
      load: (source) => (source.ref.id === "mini-costume" ? Promise.reject(new Error("load failed")) : Promise.resolve(true)),
    });

    const result = await h.session.apply(miniRef, false);

    expect([result, h.loadedIds(), h.session.active()?.problem]).toEqual(["ok", ["mini-costume", "violet-gothic"], "model-load-failed"]);
  });

  it("既定のモデルも読めなければ failed を返し、active() は呼ぶ前のままで、背景を替えず、sceneFailed を出す", async () => {
    const h = await mountRunning({ load: (_source, callNo) => Promise.resolve(callNo === 1) });
    const activeBefore = h.session.active();

    const result = await h.session.apply(miniRef, false);

    expect([result, h.loadedIds(), h.notices, h.backgrounds, h.mutations]).toEqual([
      "failed",
      ["mini-costume", "violet-gothic"],
      [UI_MESSAGES.sceneFailed],
      [],
      [],
    ]);
    expect(h.session.active()).toBe(activeBefore);
    expect(h.session.phase()).toBe("running");
  });
});

describe("th-session-switch: 切り替えと再読込", () => {
  it("同じ source と id の別のオブジェクトでは読まず、再読込は同じモデルでも読み直して知らせをもう一度出す", async () => {
    const h = mount();

    const boot = await h.session.apply(brokenRef, false);
    const sameRef = await h.session.apply({ ...brokenRef }, false);
    const loadsAfterSameRef = h.loads.length;
    const reload = await h.session.apply(brokenRef, true);
    const loadsAfterReload = h.loads.length;
    const noticeCount = h.notices.length;

    expect([loadsAfterSameRef, loadsAfterReload, noticeCount]).toEqual([1, 2, 2]);
    expect([boot, sameRef, reload, h.listCalls()]).toEqual(["ok", "ok", "ok", 2]);
    expect(h.notices).toEqual([UI_MESSAGES.modelFallback, UI_MESSAGES.modelFallback]);
  });

  it("選んだモデルが変わると一覧を取り直して読み、同じ problem と requested の組の知らせは再読込のほかでは 1 回", async () => {
    const h = mount();
    await h.session.apply(DEFAULT_MODEL, false);

    const switched = await h.session.apply(miniRef, false);
    const afterSwitch = [h.listCalls(), h.loadedIds(), h.lastBackground(), h.notices.length];
    await h.session.apply(brokenRef, false);
    const afterBroken = h.notices.length;
    await h.session.apply(miniRef, false);
    await h.session.apply(brokenRef, false);

    expect(switched).toBe("ok");
    expect(afterSwitch).toEqual([2, ["violet-gothic", "mini-costume"], miniEntry.backgroundUrl, 0]);
    expect([afterBroken, h.notices.length]).toEqual([1, 1]);
  });

  it("知らせは (problem, requested) の組ごとに 1 回で、再読込を押した時だけもう一度出す", async () => {
    const h = mount();

    await h.session.apply(brokenRef, false);
    await h.session.apply(missingImageRef, false);
    await h.session.apply(brokenRef, false);
    const noticesAfterReturn = h.notices.length;
    await h.session.apply(brokenRef, true);

    expect([noticesAfterReturn, h.notices.length]).toEqual([2, 3]);
    expect(h.notices).toEqual([UI_MESSAGES.modelFallback, UI_MESSAGES.modelFallback, UI_MESSAGES.modelFallback]);
  });

  it("再読込の間は reloading() が true で、状態が変わるたびに onChange を呼ぶ", async () => {
    const hold = gate<boolean>();
    const h = mount({ load: (_source, callNo) => (callNo === 2 ? hold.promise : Promise.resolve(true)) });
    await h.session.apply(DEFAULT_MODEL, false);
    const reloadingAfterBoot = h.session.reloading();
    const changesBefore = h.changes();

    const reload = h.session.apply(DEFAULT_MODEL, true);
    await h.reached("load#2");
    const reloadingDuring = h.session.reloading();
    const changesDuring = h.changes();
    hold.resolve(true);
    await reload;

    expect([reloadingAfterBoot, reloadingDuring, h.session.reloading()]).toEqual([false, true, false]);
    expect([changesDuring > changesBefore, h.changes() > changesDuring]).toEqual([true, true]);
  });
});

describe("th-session-refresh: 接続の設定を保存した後の一覧の読み直し", () => {
  it("running の間は、選んだモデルが同じでも一覧を取り直し、新しい一覧で描くモデルを決め直す", async () => {
    const withoutMini: ModelCatalog = { entries: [defaultEntry], userDir: "/data/models" };
    const h = mount({ list: (callNo) => Promise.resolve(listed(callNo === 1 ? withoutMini : catalog)) });
    await h.session.apply(miniRef, false);
    const bootProblem = h.session.active()?.problem;

    const result = await h.session.refresh(miniRef);

    expect([bootProblem, result, h.listCalls(), h.loadedIds(), h.session.active()?.problem, h.lastBackground()]).toEqual([
      "model-not-found",
      "ok",
      2,
      ["violet-gothic", "mini-costume"],
      null,
      miniEntry.backgroundUrl,
    ]);
  });

  it("読み直しでは、同じ problem と requested の組の知らせを出し直さない", async () => {
    const h = mount();
    await h.session.apply(brokenRef, false);

    const result = await h.session.refresh(brokenRef);

    expect([result, h.listCalls(), h.loadedIds(), h.notices]).toEqual(["ok", 2, ["violet-gothic", "violet-gothic"], [UI_MESSAGES.modelFallback]]);
  });

  it("起動の load の間の読み直しは deferred を返し、起動が ok で終わると、選んだモデルが同じでも一覧を取り直して読む", async () => {
    const bootLoad = gate<boolean>();
    const h = mount({ load: (_source, callNo) => (callNo === 1 ? bootLoad.promise : Promise.resolve(true)) });

    const bootApply = h.session.apply(miniRef, false);
    await h.reached("load:mini-costume");
    const deferred = await h.session.refresh({ ...miniRef });
    bootLoad.resolve(true);
    const bootResult = await bootApply;
    await h.reached("load#2");

    expect([deferred, bootResult, h.listCalls(), h.loadedIds()]).toEqual(["deferred", "ok", 2, ["mini-costume", "mini-costume"]]);
  });
});

describe("th-session-latest: 後の呼び出しの優先", () => {
  const loadOvertaken = async () => {
    const lateA = gate<boolean>();
    const h = await mountRunning({ load: (source) => (source.ref.id === "a" ? lateA.promise : Promise.resolve(true)) });
    const first = h.session.apply(entryA.ref, false);
    await h.reached("load:a");
    await h.session.apply(entryB.ref, false);
    lateA.resolve(false);
    const firstResult = await first;
    return { loadedIds: h.loadedIds(), firstResult, activeId: h.activeId(), background: h.lastBackground() };
  };

  const listOvertaken = async () => {
    const lateList = gate<ModelCatalog>();
    const h = await mountRunning({ list: (callNo) => listedLater(callNo === 2 ? lateList.promise : Promise.resolve(catalog)) });
    const first = h.session.apply(entryA.ref, false);
    await h.reached("list#2");
    await h.session.apply(entryB.ref, false);
    lateList.resolve(catalog);
    const firstResult = await first;
    return { loadedIds: h.loadedIds(), firstResult, activeId: h.activeId(), background: h.lastBackground() };
  };

  const switchBack = async () => {
    const lateList = gate<ModelCatalog>();
    const h = await mountRunning({ list: (callNo) => listedLater(callNo === 2 ? lateList.promise : Promise.resolve(catalog)) }, entryX.ref);
    const first = h.session.apply(entryA.ref, false);
    await h.reached("list#2");
    await h.session.apply(entryX.ref, false);
    lateList.resolve(catalog);
    const firstResult = await first;
    return { loadedIds: h.loadedIds(), firstResult, activeId: h.activeId(), background: h.lastBackground() };
  };

  it("追い越された apply は superseded を返し、既定へ戻さず、背景も差し替えず、後の apply のモデルを描く", async () => {
    const overtakenLoad = await loadOvertaken();
    const overtakenList = await listOvertaken();
    const backAgain = await switchBack();

    expect([
      overtakenLoad.loadedIds,
      overtakenLoad.firstResult,
      overtakenList.loadedIds,
      overtakenList.firstResult,
      backAgain.loadedIds,
      backAgain.firstResult,
      backAgain.activeId,
    ]).toEqual([["a", "b"], "superseded", ["b"], "superseded", ["x"], "superseded", "x"]);
    expect([
      [overtakenLoad.activeId, overtakenLoad.background],
      [overtakenList.activeId, overtakenList.background],
      [backAgain.activeId, backAgain.background],
    ]).toEqual([
      ["b", entryB.backgroundUrl],
      ["b", entryB.backgroundUrl],
      ["x", entryX.backgroundUrl],
    ]);
  });
});

describe("th-session-boot-defer: 起動の間に来た apply", () => {
  it("起動の load の間の apply は deferred を返して load を呼ばず、起動が ok で終わると最後に覚えた値で 1 回だけ apply する", async () => {
    const bootLoad = gate<boolean>();
    const h = mount({ load: (source) => (source.ref.id === "mini-costume" ? bootLoad.promise : never()) });

    const bootApply = h.session.apply(miniRef, false);
    await h.reached("load:mini-costume");
    const duringBoot = [h.session.phase(), h.session.reloading()];
    const deferredResults = [await h.session.apply(entryB.ref, false), await h.session.apply(entryA.ref, true)];
    const loadedWhileBooting = h.loadedIds();
    bootLoad.resolve(true);

    expect([deferredResults, await bootApply, h.session.phase(), await h.reached("load:a").then(() => h.loadedIds())]).toEqual([
      ["deferred", "deferred"],
      "ok",
      "running",
      ["mini-costume", "a"],
    ]);
    expect([duringBoot, loadedWhileBooting]).toEqual([["booting", true], ["mini-costume"]]);
    expect([h.activeId(), h.session.reloading()]).toEqual(["mini-costume", true]);
  });

  it("覚えた requested が起動と同じで force でなければ、後追いの apply を始めない", async () => {
    const bootLoad = gate<boolean>();
    const h = mount({ load: () => bootLoad.promise });

    const bootApply = h.session.apply(miniRef, false);
    await h.reached("load:mini-costume");
    const deferredResults = [await h.session.apply(entryB.ref, false), await h.session.apply({ ...miniRef }, false)];
    bootLoad.resolve(true);
    const bootResult = await bootApply;
    const sentinel = await h.session.apply(entryX.ref, false);

    expect([deferredResults, bootResult, sentinel]).toEqual([["deferred", "deferred"], "ok", "ok"]);
    expect([h.listCalls(), h.loadedIds()]).toEqual([2, ["mini-costume", "x"]]);
  });
});

describe("th-session-boot-failure: 起動の状態", () => {
  const bootFallback = async () => {
    const h = mount({ load: (source) => Promise.resolve(source.ref.id !== "mini-costume") });
    const result = await h.session.apply(miniRef, false);
    return { h, result, phase: h.session.phase() };
  };

  const bootFailed = async (retryLoad: (source: StageModelSource) => Promise<boolean> = () => Promise.resolve(true)) => {
    const miniLoad = gate<boolean>();
    const defaultLoad = gate<boolean>();
    const booted = { current: false };
    const bootLoad = (source: StageModelSource): Promise<boolean> => (source.ref.id === "mini-costume" ? miniLoad.promise : defaultLoad.promise);
    const h = mount({ load: (source) => (booted.current ? retryLoad(source) : bootLoad(source)) });
    const bootApply = h.session.apply(miniRef, false);
    await h.reached("load:mini-costume");
    const deferredResult = await h.session.apply(entryB.ref, false);
    miniLoad.resolve(false);
    await h.reached("load:violet-gothic");
    defaultLoad.resolve(false);
    const result = await bootApply;
    booted.current = true;
    const loadedIds = h.loadedIds();
    const notices = [...h.notices];
    return { h, result, phase: h.session.phase(), loadedIds, deferredResult, notices };
  };

  it("起動の戻しで読めれば ok で running。両方読めなければ failed で boot-failed になり、覚えた apply を捨てる。その後の apply は一覧を取り直して起動をやり直し、読めれば ok で running", async () => {
    const fallback = await bootFallback();
    const failed = await bootFailed();
    const atFailure = { active: failed.h.session.active(), notices: failed.notices };

    const retried = await failed.h.session.apply(entryX.ref, true);

    expect([fallback.result, fallback.phase, failed.result, failed.phase, failed.loadedIds, retried, failed.h.session.phase()]).toEqual([
      "ok",
      "running",
      "failed",
      "boot-failed",
      ["mini-costume", "violet-gothic"],
      "ok",
      "running",
    ]);
    expect([fallback.h.session.active()?.problem, fallback.h.notices]).toEqual(["model-load-failed", [UI_MESSAGES.modelFallback]]);
    expect([failed.deferredResult, atFailure]).toEqual(["deferred", { active: null, notices: [] }]);
    expect([failed.h.loadedIds(), failed.h.listCalls(), failed.h.activeId(), failed.h.lastBackground(), failed.h.notices]).toEqual([
      ["mini-costume", "violet-gothic", "x"],
      2,
      "x",
      entryX.backgroundUrl,
      [],
    ]);
  });

  it("起動のやり直しも読めなければ failed を返し、押すたびに sceneFailed を出し、boot-failed のまま", async () => {
    const failed = await bootFailed(() => Promise.resolve(false));

    const first = await failed.h.session.apply(entryX.ref, true);
    const second = await failed.h.session.apply(entryX.ref, true);

    expect([first, second, failed.h.session.phase(), failed.h.session.active()]).toEqual(["failed", "failed", "boot-failed", null]);
    expect([failed.h.loadedIds().slice(2), failed.h.notices]).toEqual([
      ["x", "violet-gothic", "x", "violet-gothic"],
      [UI_MESSAGES.sceneFailed, UI_MESSAGES.sceneFailed],
    ]);
  });

  it("起動のやり直しの途中に次のやり直しが来たら後のものだけを使い、先のものは superseded で描かない。再読込でやり直している間は reloading() が true", async () => {
    const lateX = gate<boolean>();
    const failed = await bootFailed((source) => (source.ref.id === "x" ? lateX.promise : Promise.resolve(true)));

    const first = failed.h.session.apply(entryX.ref, true);
    await failed.h.reached("load:x");
    const reloadingDuring = failed.h.session.reloading();
    const second = await failed.h.session.apply(entryB.ref, false);
    lateX.resolve(true);
    const firstResult = await first;

    expect([firstResult, second, failed.h.session.phase(), reloadingDuring, failed.h.session.reloading()]).toEqual(["superseded", "ok", "running", true, false]);
    expect([failed.h.activeId(), failed.h.lastBackground(), failed.h.loadedIds().slice(2)]).toEqual(["b", entryB.backgroundUrl, ["x", "b"]]);
  });

  it("onRecovered は起動のやり直しが成功した時だけ 1 回呼び、最初の起動の成功・やり直しの失敗・running の間の切り替えでは呼ばない", async () => {
    const booted = mount();
    await booted.session.apply(miniRef, false);
    const readable = { current: false };
    const failed = await bootFailed(() => Promise.resolve(readable.current));

    await failed.h.session.apply(entryX.ref, true);
    const afterFailedRetry = failed.h.recoveries();
    readable.current = true;
    await failed.h.session.apply(entryX.ref, true);
    const afterRecovered = failed.h.recoveries();
    await failed.h.session.apply(entryB.ref, false);

    expect([booted.recoveries(), afterFailedRetry, afterRecovered, failed.h.recoveries()]).toEqual([0, 0, 1, 1]);
  });
});

describe("th-session-catalog-error: 一覧を取れない", () => {
  it.each([
    { name: "失敗の Result（relay-unreachable）", list: (): Promise<Result<ModelCatalog, RelayFailure>> => Promise.resolve({ ok: false, code: "relay-unreachable" }) },
    { name: "例外", list: (): Promise<Result<ModelCatalog, RelayFailure>> => Promise.reject(new Error("model:list failed")) },
  ])("modelList が $name で終わると DEFAULT_MODEL の rootUrl と既定の背景で読み、catalog は null", async ({ list }) => {
    const h = mount({ list });

    const result = await h.session.apply(miniRef, false);

    const loadedUrl = h.loads[0]?.rootUrl;
    expect([loadedUrl, h.session.catalog()]).toEqual(["/assets/models/builtin/violet-gothic/", null]);
    expect([result, h.lastBackground(), h.session.active()?.problem, h.notices]).toEqual([
      "ok",
      DEFAULT_BACKGROUND_URL,
      "model-not-found",
      [UI_MESSAGES.modelFallback],
    ]);
  });
});
