import { describe, expect, it, vi } from "vitest";
import { appMenuTemplate } from "../../../src/main/app/app-menu";
import type { AppMenuItem } from "../../../src/main/app/app-menu";

const QUIT_ACCELERATOR = "CommandOrControl+Q";

const itemsOf = (close: () => void): readonly AppMenuItem[] => appMenuTemplate({ close }).flatMap((menu) => menu.submenu);

const rolesOf = (items: readonly AppMenuItem[]): readonly string[] => items.flatMap((item) => ("role" in item ? [item.role] : []));

describe("appMenuTemplate", () => {
  it("Cmd+Q の項目は、クリックで close の処理になる", () => {
    const close = vi.fn();
    const clickable = itemsOf(close).flatMap((item) => ("click" in item ? [item] : []));
    const quitItem = clickable.find((item) => item.accelerator === QUIT_ACCELERATOR);
    expect(quitItem).toBeDefined();
    quitItem?.click();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("アプリを終了させる role の項目を持たない", () => {
    expect(rolesOf(itemsOf(vi.fn()))).not.toContain("quit");
  });

  it("テキスト入力に要る編集の項目（取り消し・やり直し・切り取り・コピー・貼り付け・すべて選択）を持つ", () => {
    expect(rolesOf(itemsOf(vi.fn()))).toEqual(expect.arrayContaining(["undo", "redo", "cut", "copy", "paste", "selectAll"]));
  });
});
