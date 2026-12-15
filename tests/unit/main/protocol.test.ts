import { describe, expect, it, vi } from "vitest";
import { resolveAppPath } from "../../../src/main/app/protocol";

vi.mock("electron", () => ({ app: {}, net: {}, protocol: {} }));

const roots = { renderer: "/r", assets: "/a", builtinModels: "/a/models", userModels: "/u/models" };

const LONGEST_ID = "a".repeat(64);

const MODEL_CONTROL_URL = "app://room/models/user/mini/parts/a.png";

const OUTSIDE_URLS = [
  "app://room/renderer/../../etc/passwd",
  "app://room/renderer/%2e%2e/%2e%2e/etc/passwd",
  "app://room/renderer/..%2f..%2fetc/passwd",
  "app://other/renderer/index.html",
];

const MODEL_REJECTED_URLS = [
  "app://room/models/other/mini/rig.json",
  "app://room/models/mini/rig.json",
  "app://room/models/user/../rig.json",
  "app://room/models/user/%2e%2e/rig.json",
  "app://room/models/user/..%2Fx/rig.json",
  "app://room/models/user/a%20b/rig.json",
  "app://room/models/user/%E3%81%82/rig.json",
  "app://room/models/user/-a/rig.json",
  "app://room/models/user//rig.json",
  `app://room/models/user/${LONGEST_ID}a/rig.json`,
  "app://room/models/user/mini",
  "app://room/models/user/mini/",
  "app://room/models/user/mini/..%2Fx.json",
  "app://room/models/user/mini/a%2F..%2Fb.json",
  "app://room/models/user/mini/a%2F.%2Fb.json",
  "app://room/models/user/mini/a%2F%2Fb.json",
  "app://room/models/user/mini/a.json%2F",
  "app://room/models/user/mini/a%00.json",
  "app://room/models/user/mini/a%5Cb.json",
  "app://room/models/user/mini/%E0%A4%A.json",
  "app://room/models/user/mini/x.js",
  "app://room/models/user/mini/x",
  "app://room/models/user/mini/x.exe",
];

describe("resolveAppPath", () => {
  it("/renderer/ と /assets/ の URL は、それぞれの根の下の scope が空のパスになる", () => {
    expect([
      resolveAppPath("app://room/renderer/index.html", roots),
      resolveAppPath("app://room/assets/background/room_bg.jpg", roots),
    ]).toEqual([
      { ok: true, value: { root: "/r", scope: "", target: "/r/index.html" } },
      { ok: true, value: { root: "/a", scope: "", target: "/a/background/room_bg.jpg" } },
    ]);
  });

  it("tm-protocol-model-path: /models/ の下の json・png・jpg のパスは、モデルの根とモデルの id と対象のファイルへ解決される", () => {
    const resolved = [
      "app://room/models/builtin/violet-gothic/rig.json",
      "app://room/models/user/mini/parts/a.png",
      "app://room/models/user/mini/room_bg.jpg",
      `app://room/models/user/${LONGEST_ID}/rig.json`,
    ].map((url) => resolveAppPath(url, roots));
    expect(resolved).toEqual([
      { ok: true, value: { root: "/a/models", scope: "violet-gothic", target: "/a/models/violet-gothic/rig.json" } },
      { ok: true, value: { root: "/u/models", scope: "mini", target: "/u/models/mini/parts/a.png" } },
      { ok: true, value: { root: "/u/models", scope: "mini", target: "/u/models/mini/room_bg.jpg" } },
      { ok: true, value: { root: "/u/models", scope: LONGEST_ID, target: `/u/models/${LONGEST_ID}/rig.json` } },
    ]);
  });

  it("tm-protocol-model-reject: source・id・残りのパス・拡張子が規則に合わない /models/ の URL は protocol-not-found", () => {
    expect(resolveAppPath(MODEL_CONTROL_URL, roots).ok).toBe(true);
    expect(MODEL_REJECTED_URLS.filter((url) => resolveAppPath(url, roots).ok)).toEqual([]);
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
