import { describe, expect, it } from "vitest";
import { greetingLineId, renderTemplate } from "../../../src/shared/lines";

describe("lines", () => {
  it("テンプレートに値を差し込む", () => {
    expect(renderTemplate("open-schedule", { count: "3" })).toBe("今日の予定は3件あります。チェックで完了にできます。");
  });

  it("挨拶は 5 時から朝、11 時から昼、18 時から夜", () => {
    expect([4, 5, 10, 11, 17, 18].map(greetingLineId)).toEqual([
      "greet-night",
      "greet-morning",
      "greet-morning",
      "greet-day",
      "greet-day",
      "greet-night",
    ]);
  });
});
