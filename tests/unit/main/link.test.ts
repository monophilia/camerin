import { describe, expect, it } from "vitest";
import { EMPTY_STORE, ORCA_LINK } from "../../../src/contract/types";
import type { NoticeKind, OrcaNotice, OrcaQuestion, StoreData } from "../../../src/contract/types";
import { shouldSystemNotify, trayTitle, trayTitleFor, unreadCount } from "../../../src/main/services/attention";
import { createLinkTracker } from "../../../src/main/services/orca-link";

const AT = "2026-12-15T09:00:00+09:00";
const START = new Date(2026, 11, 15, 9, 0, 0).getTime();

const notice = (id: string, kind: NoticeKind, read: boolean): OrcaNotice => ({
  id,
  kind,
  title: "通知",
  body: null,
  itemNumber: null,
  createdAt: AT,
  read,
});

const question = (id: string, answered: boolean): OrcaQuestion => ({
  id,
  itemNumber: null,
  text: "どうしますか",
  options: [],
  recommended: null,
  multi: false,
  allowFreeText: true,
  askedAt: AT,
  answered,
});

const STORE: StoreData = {
  ...EMPTY_STORE,
  orca: {
    ...EMPTY_STORE.orca,
    notices: [notice("n1", "done", false), notice("n2", "error", false), notice("n3", "info", true)],
    questions: [question("q1", false), question("q2", true)],
  },
};

const trackerAt = () => {
  const clock = { now: START };
  const tracker = createLinkTracker(() => clock.now);
  return { clock, tracker };
};

describe("orca-link", () => {
  it("最後の呼び出しから ttlMs ちょうどまでは接続中、1 ミリ秒過ぎると未接続", () => {
    const { clock, tracker } = trackerAt();
    tracker.setListening(true);
    tracker.touch();
    clock.now = START + ORCA_LINK.ttlMs;
    const atTtl = tracker.state();
    clock.now = START + ORCA_LINK.ttlMs + 1;
    const afterTtl = tracker.state();
    expect([atTtl, afterTtl]).toEqual(["connected", "disconnected"]);
  });

  it("呼び出しのたびに経過は 0 に戻り、ttlMs は最後の呼び出しから数える", () => {
    const { clock, tracker } = trackerAt();
    tracker.setListening(true);
    tracker.touch();
    clock.now = START + ORCA_LINK.ttlMs;
    tracker.touch();
    clock.now = START + ORCA_LINK.ttlMs * 2;
    expect(tracker.state()).toBe("connected");
  });

  it("呼び出しが無い間と、サーバーを止めた後は未接続", () => {
    const { tracker } = trackerAt();
    tracker.setListening(true);
    const beforeTouch = tracker.state();
    tracker.touch();
    const whileListening = tracker.state();
    tracker.setListening(false);
    const afterStop = tracker.state();
    expect(whileListening).toBe("connected");
    expect([beforeTouch, afterStop]).toEqual(["disconnected", "disconnected"]);
  });
});

describe("attention", () => {
  it("未読の件数は、未読の通知と未回答の質問の和", () => {
    expect(unreadCount(STORE)).toBe(3);
  });

  it("通知センターに出すのは、非表示の間の needs-you と error だけ", () => {
    expect([
      shouldSystemNotify("needs-you", "hidden"),
      shouldSystemNotify("error", "hidden"),
      shouldSystemNotify("info", "hidden"),
      shouldSystemNotify("done", "hidden"),
      shouldSystemNotify("error", "manual"),
    ]).toEqual([true, true, false, false, false]);
  });

  it("トレイの題は、0 件なら「部屋」、3 件なら「部屋 3」", () => {
    expect([trayTitle(0), trayTitle(3)]).toEqual(["部屋", "部屋 3"]);
  });

  it("未読が 3 件でも、未接続の間のトレイの題は件数を出さない", () => {
    expect([trayTitleFor(STORE, "connected"), trayTitleFor(STORE, "disconnected")]).toEqual(["部屋 3", "部屋"]);
  });
});
