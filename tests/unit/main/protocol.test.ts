import { describe, expect, it, vi } from "vitest";
import { resolveAppPath } from "../../../src/main/app/protocol";

vi.mock("electron", () => ({ app: {}, net: {}, protocol: {} }));

const roots = { renderer: "/r", assets: "/a" };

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
      resolveAppPath("app://room/assets/models/room/room.glb", roots),
    ]).toEqual([
      { ok: true, value: "/r/index.html" },
      { ok: true, value: "/a/models/room/room.glb" },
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
