import { describe, expect, it } from "vitest";
import { createWebPlatform } from "../../../src/renderer/platform/web";

const open = (hash: string): Window => {
  window.history.replaceState(null, "", `/index.html${hash}`);
  return window;
};

describe("tp-web", () => {
  it("フラグメントの relay と token を読み、フラグメントを消す", async () => {
    const win = open("#relay=http%3A%2F%2F127.0.0.1%3A9&token=t");
    const platform = createWebPlatform(win);
    expect(await platform.relayEndpoint()).toEqual({ ok: true, value: { baseUrl: "http://127.0.0.1:9", token: "t" } });
    expect(win.location.hash).toBe("");
  });

  it("フラグメントが無ければ relayEndpoint は null", async () => {
    const platform = createWebPlatform(open(""));
    expect(await platform.relayEndpoint()).toEqual({ ok: true, value: null });
  });

  it("capabilities は presence と windowControl だけ true", () => {
    const platform = createWebPlatform(open(""));
    expect(platform.kind).toBe("web");
    expect(platform.capabilities()).toEqual({
      presence: true,
      tray: false,
      localRelay: false,
      openModelsFolder: false,
      openOrcaApp: false,
      windowControl: true,
    });
  });

  it("emitPresence が onPresenceSample に届き、showWindow が calls に残る", async () => {
    const win = open("");
    const platform = createWebPlatform(win);
    const received: unknown[] = [];
    platform.onPresenceSample((sample) => received.push(sample));
    const sample = { idleSeconds: 400, locked: false, onBattery: true };
    win.__camerinTest?.emitPresence(sample);
    await platform.showWindow(true);
    expect(received).toEqual([sample]);
    expect(win.__camerinTest?.calls.showWindow).toEqual([{ focus: true }]);
  });
});

describe("tp-web-open-external", () => {
  it("https だけを calls に残し、それ以外は残さず open-failed", async () => {
    const win = open("");
    const platform = createWebPlatform(win);
    expect(await platform.openExternal("https://example.com")).toEqual({ ok: true, value: true });
    for (const url of ["http://example.com", "javascript:alert(1)", "file:///etc", "not a url"]) {
      expect(await platform.openExternal(url)).toEqual({ ok: false, code: "open-failed" });
    }
    expect(win.__camerinTest?.calls.openExternal).toEqual(["https://example.com"]);
  });
});
