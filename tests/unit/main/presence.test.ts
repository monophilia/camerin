import { describe, expect, it } from "vitest";
import type { PresenceState } from "../../../src/contract/types";
import { classifyIdleSample, reducePresence } from "../../../src/main/services/presence";

const auto: PresenceState = { mode: "auto", intent: "autonomous" };
const manual: PresenceState = { mode: "manual", intent: "attentive" };

describe("presence", () => {
  it("無操作 299 秒は active、300 秒は idle、ロック中は locked", () => {
    expect([classifyIdleSample(299, false), classifyIdleSample(300, false), classifyIdleSample(0, true)]).toEqual([
      "active",
      "idle",
      "locked",
    ]);
  });

  it("非表示で idle になると、自動表示・自律行動・フォーカスを奪わない表示", () => {
    expect(reducePresence({ mode: "hidden", intent: "attentive" }, "idle")).toEqual({
      state: { mode: "auto", intent: "autonomous" },
      effect: "show-inactive",
    });
  });

  it("自動表示中に操作が戻ると非表示にし、手動表示中は非表示にしない", () => {
    expect([reducePresence(auto, "active").effect, reducePresence(manual, "active").effect]).toEqual(["hide", "none"]);
  });

  it("手動表示中の idle は表示のまま自律行動に移り、操作が戻っても intent を保つ", () => {
    const idled = reducePresence(manual, "idle");
    expect(idled.state).toEqual({ mode: "manual", intent: "autonomous" });
    expect(reducePresence(idled.state, "active").state).toEqual({ mode: "manual", intent: "autonomous" });
  });
});
