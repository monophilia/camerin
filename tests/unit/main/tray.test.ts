import { describe, expect, it, vi } from "vitest";
import { createTray } from "../../../src/main/adapters/tray";

type TrayMenuItem = { readonly label: string; click(): void };

const electron = vi.hoisted(() => ({ templates: new Array<readonly TrayMenuItem[]>() }));

vi.mock("electron", () => ({
  Menu: {
    buildFromTemplate: (template: readonly TrayMenuItem[]) => {
      electron.templates.push(template);
      return {};
    },
  },
  Tray: class {
    setTitle = vi.fn();
    setToolTip = vi.fn();
    setContextMenu = vi.fn();
  },
  nativeImage: { createEmpty: () => ({}) },
}));

describe("createTray", () => {
  it("tm-tray-hide: メニューは「お部屋を開く」「お部屋を閉じる」「終了」の順で、「お部屋を閉じる」は hide を呼ぶ", () => {
    const handlers = { open: vi.fn(), hide: vi.fn(), quit: vi.fn() };

    createTray(handlers);
    const items = electron.templates.at(-1) ?? [];
    items.find((item) => item.label === "お部屋を閉じる")?.click();

    expect({ labels: items.map((item) => item.label), hideCalls: handlers.hide.mock.calls.length }).toEqual({
      labels: ["お部屋を開く", "お部屋を閉じる", "終了"],
      hideCalls: 1,
    });
  });
});
