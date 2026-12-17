import { describe, expect, it } from "vitest";
import { dateTimeText } from "../../../src/renderer/hud/date-time";

describe("詳細の日時の形", () => {
  it.each<readonly [Date, string]>([
    [new Date(2026, 0, 5, 9, 7, 30), "2026/01/05 09:07"],
    [new Date(2026, 11, 15, 18, 15, 0), "2026/12/15 18:15"],
  ])("th-split-news・th-split-notices: %s は端末の時刻で 年/月/日 時:分 にし、月・日・時・分は 2 桁、秒は出さない", (at, expected) => {
    expect(dateTimeText(at.toISOString())).toBe(expected);
  });

  it("th-split-news・th-split-notices: 日時として読めない文字列は null", () => {
    expect(dateTimeText("not-a-date")).toBe(null);
  });
});
