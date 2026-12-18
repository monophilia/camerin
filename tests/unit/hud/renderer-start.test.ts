import { afterEach, describe, expect, it, vi } from "vitest";
import { LAUNCHER_ITEMS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../../src/contract/types";
import type { PlatformCapabilities, RelayEndpoint } from "../../../src/contract/types";
import { startRenderer } from "../../../src/renderer/app/start";
import { createFakePlatform, settle } from "../../helpers/fake-platform";

const TOKEN = "client-token-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const ENDPOINT: RelayEndpoint = { baseUrl: "http://127.0.0.1:47821", token: TOKEN };
const DESKTOP: Partial<PlatformCapabilities> = { presence: true, tray: true, localRelay: true };

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const countOf = (mark: string): number => document.querySelectorAll(selectorOf(mark)).length;

const text = (mark: string): string | null => document.querySelector(selectorOf(mark))?.textContent ?? null;

const click = (mark: string): void => {
  document.querySelector<HTMLElement>(selectorOf(mark))?.click();
};

const expanded = (mark: string): boolean => document.querySelector(selectorOf(mark))?.getAttribute("aria-expanded") === "true";

const openedTitle = (): string | null => document.querySelector(selectorOf(UI_MARKS.panel))?.getAttribute("aria-label") ?? null;

const mountPage = (): void => {
  const background = document.createElement("img");
  background.setAttribute(UI_ATTRIBUTE, UI_MARKS.roomBackground);
  const canvas = document.createElement("canvas");
  canvas.setAttribute(UI_ATTRIBUTE, UI_MARKS.canvas);
  const hudRoot = document.createElement("div");
  hudRoot.id = "hud-root";
  document.body.replaceChildren(background, canvas, hudRoot);
};

const NARROW_WIDTH = 600;

const stubNarrowViewport = (): void => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    media: query,
    matches: NARROW_WIDTH <= Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Number.NaN),
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined,
  }));
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const launch = () => {
  stubNarrowViewport();
  mountPage();
  const fake = createFakePlatform(ENDPOINT, DESKTOP);
  fake.holdEndpoint.current = true;
  const started = { current: false };
  void startRenderer({ createPlatform: async () => fake.platform }).then(() => {
    started.current = true;
  });
  return { fake, started };
};

describe("renderer の起動: 組み立ての順", () => {
  it("tw-boot: 接続先の読み出しが返る前に、パネル・接続の帯・設定のパネル・在席とトレイの受け口を組み終える。connecting の間は接続のタブを開かず、中継サーバーへ要求を出さない", async () => {
    const { fake, started } = launch();
    await settle();
    const assembled = {
      started: started.current,
      handle: countOf(UI_MARKS.launcherHandle),
      banner: text(UI_MARKS.relayBanner),
      panel: openedTitle(),
      receivers: [...fake.receivers],
      endpointReads: fake.heldEndpoints.length,
    };
    click(UI_MARKS.launcherHandle);
    const menu = expanded(UI_MARKS.launcherHandle);
    click("launcher:settings");
    await settle();

    expect(assembled).toEqual({
      started: true,
      handle: 1,
      banner: UI_MESSAGES.relayDisconnected,
      panel: null,
      receivers: ["presence-sample", "tray-command", "close-requested", "second-instance"],
      endpointReads: 1,
    });
    expect({ menu, panel: openedTitle(), banner: text(UI_MARKS.relayBanner), requests: fake.requests, opens: fake.openCalls.current }).toEqual({
      menu: true,
      panel: LAUNCHER_ITEMS.settings.title,
      banner: UI_MESSAGES.relayDisconnected,
      requests: [],
      opens: 0,
    });
  });

  it("tw-boot: 接続先が返ると、createPlatform の platform で中継サーバーのソケットを開き、画面からの api の呼び出しはその接続先へ Bearer で出る", async () => {
    const { fake } = launch();
    await settle();

    fake.heldEndpoints[0]?.();
    await settle();
    click("launcher:settings");
    await settle();

    expect(fake.sockets.map((socket) => ({ url: socket.url, protocols: socket.protocols }))).toEqual([
      { url: "ws://127.0.0.1:47821/api/v1/events", protocols: ["camerin.v1", `camerin.token.${TOKEN}`] },
    ]);
    expect(fake.requests.map((request) => ({ url: request.url, authorization: request.authorization }))).toEqual([
      { url: "http://127.0.0.1:47821/api/v1/mcp/info", authorization: `Bearer ${TOKEN}` },
    ]);
  });
});
