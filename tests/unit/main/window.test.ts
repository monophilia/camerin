import { describe, expect, it, vi } from "vitest";
import { createRoomWindow } from "../../../src/main/app/window";

type WindowOptions = { readonly width?: number; readonly height?: number; readonly minWidth?: number; readonly minHeight?: number };

const electron = vi.hoisted(() => ({ created: new Array<WindowOptions>() }));

vi.mock("electron", () => ({
  BrowserWindow: class {
    webContents = {
      on: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      session: { setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn() },
    };

    constructor(options: WindowOptions) {
      electron.created.push(options);
    }

    on = vi.fn();
  },
}));

describe("createRoomWindow", () => {
  it("tm-window-min: ウィンドウは 1280×800 で作り、最小の大きさは 480×560", () => {
    createRoomWindow("/preload/index.cjs");
    const options = electron.created.at(-1);

    expect(options).toMatchObject({ width: 1280, height: 800, minWidth: 480, minHeight: 560 });
  });
});
