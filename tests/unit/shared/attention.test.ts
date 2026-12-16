import { describe, expect, it } from "vitest";
import { EMPTY_STORE } from "../../../src/contract/types";
import type { NoticeKind, OrcaNotice, OrcaQuestion, StoreData } from "../../../src/contract/types";
import { shouldSystemNotify, trayTitle, trayTitleFor, unreadCount } from "../../../src/shared/attention";

const AT = "2026-12-15T09:00:00+09:00";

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

describe("attention", () => {
  it("未読の件数は、未読の通知と未回答の質問の和", () => {
    expect(unreadCount(STORE)).toBe(3);
  });

  it("ts-attention: 通知センターに出すのは、非表示の間の needs-you と error だけ", () => {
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

  it("ts-attention: 未読 2 と未回答 1 で接続中なら「部屋 3」、未接続の間は件数を出さない", () => {
    expect([trayTitleFor(STORE, "connected"), trayTitleFor(STORE, "disconnected")]).toEqual(["部屋 3", "部屋"]);
  });
});
