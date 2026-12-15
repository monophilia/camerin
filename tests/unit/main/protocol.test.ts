import { describe, expect, it, vi } from "vitest";
import { resolveAppPath } from "../../../src/main/app/protocol";

vi.mock("electron", () => ({ app: {}, net: {}, protocol: {} }));

const roots = { renderer: "/r", assets: "/a" };

const RIG_URLS = [
  "app://room/assets/rig/rig.json",
  "app://room/assets/rig/parts/face_base.png",
  "app://room/assets/rig/room_bg.jpg",
];

const OUTSIDE_URLS = [
  "app://room/renderer/../../etc/passwd",
  "app://room/renderer/%2e%2e/%2e%2e/etc/passwd",
  "app://room/renderer/..%2f..%2fetc/passwd",
  "app://other/renderer/index.html",
];

describe("resolveAppPath", () => {
  it("/renderer/ と /assets/ の URL は、それぞれの根の下のパスになる", () => {
    expect([
      resolveAppPath("app://room/renderer/index.html", roots),
      resolveAppPath("app://room/assets/rig/rig.json", roots),
    ]).toEqual([
      { ok: true, value: "/r/index.html" },
      { ok: true, value: "/a/rig/rig.json" },
    ]);
  });

  it("tm-protocol-rig-path: /assets/rig/ の下の json・png・jpg のパスは、アセットの根の下のファイルへ解決される", () => {
    const resolved = RIG_URLS.map((url) => resolveAppPath(url, roots));
    expect(resolved).toEqual([
      { ok: true, value: "/a/rig/rig.json" },
      { ok: true, value: "/a/rig/parts/face_base.png" },
      { ok: true, value: "/a/rig/room_bg.jpg" },
    ]);
  });

  it("根の外へ出るパス、符号化した ..、ほかの host は protocol-not-found", () => {
    const results = OUTSIDE_URLS.map((url) => resolveAppPath(url, roots));
    expect(results.map((result) => (result.ok ? "ok" : result.code))).toEqual([
      "protocol-not-found",
      "protocol-not-found",
      "protocol-not-found",
      "protocol-not-found",
    ]);
  });
});
