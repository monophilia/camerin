import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { ASSET_PATHS, RELAY } from "../../src/contract/types";
import { createAssetFiles } from "../../src/main/adapters/asset-files";
import { createAssetsRoute } from "../../src/main/http/assets-route";

const makeWorld = async (maxBytes: number = RELAY.maxAssetBytes) => {
  const base = await mkdtemp(join(tmpdir(), "relay-assets-"));
  onTestFinished(() => rm(base, { recursive: true, force: true }));
  const assetRoot = join(base, "assets");
  const dataDir = join(base, "data");
  const outside = join(base, "outside");
  const mini = join(assetRoot, "models", "mini");
  const other = join(assetRoot, "models", "other");
  await Promise.all([
    mkdir(join(mini, "parts", "dir.png"), { recursive: true }),
    mkdir(other, { recursive: true }),
    mkdir(join(assetRoot, "background"), { recursive: true }),
    mkdir(join(outside, "folder"), { recursive: true }),
    mkdir(join(dataDir, "models"), { recursive: true }),
  ]);
  await Promise.all([
    writeFile(join(mini, "model.json"), '{"a":1}'),
    writeFile(join(mini, "parts", "a.png"), "png-bytes"),
    writeFile(join(mini, "x.txt"), "text"),
    writeFile(join(mini, "a.json"), "{}"),
    writeFile(join(mini, "exact.json"), "0123456789abcdef"),
    writeFile(join(mini, "big.json"), "0123456789abcdefg"),
    writeFile(join(other, "secret.json"), "{}"),
    writeFile(join(assetRoot, "x.json"), "{}"),
    writeFile(join(assetRoot, ASSET_PATHS.defaultBackground), "jpg-bytes"),
    writeFile(join(outside, "secret.png"), "secret"),
    writeFile(join(outside, "folder", "rig.json"), "{}"),
    writeFile(join(outside, "folder", "room_bg.jpg"), "{}"),
  ]);
  await Promise.all([
    symlink(join(outside, "secret.png"), join(mini, "parts", "evil.png")),
    symlink(join(outside, "folder"), join(dataDir, "models", "linked")),
    symlink(other, join(assetRoot, "models", "alias")),
    symlink(join(other, "secret.json"), join(mini, "cross.json")),
  ]);
  await mkdir(join(dataDir, "models", "mine"), { recursive: true });
  await writeFile(join(dataDir, "models", "mine", "model.json"), "{}");
  const files = createAssetFiles({ assetRoot, dataDir, webRoot: null }, maxBytes);
  const app = createAssetsRoute({ files });
  return { files, app };
};

describe("assets route", () => {
  it("tr-asset-serve: モデルの json・png と背景が、拡張子に応じた content-type で中身のまま返る", async () => {
    const { app } = await makeWorld();

    const json = await app.request("/assets/models/builtin/mini/model.json");
    const png = await app.request("/assets/models/builtin/mini/parts/a.png");
    const user = await app.request("/assets/models/user/mine/model.json");
    const background = await app.request(`${RELAY.assetsPrefix}${ASSET_PATHS.defaultBackground}`);

    expect([json.status, png.status, user.status, background.status]).toEqual([200, 200, 200, 200]);
    expect([json.headers.get("content-type"), png.headers.get("content-type"), background.headers.get("content-type")]).toEqual([
      "application/json",
      "image/png",
      "image/jpeg",
    ]);
    expect([await json.text(), await png.text(), await background.text()]).toEqual(['{"a":1}', "png-bytes", "jpg-bytes"]);
  });

  it.each([
    "/assets/models/builtin/mini/../x.json",
    "/assets/models/builtin/mini/%2e%2e/x.json",
    "/assets/models/builtin/mini/a%00.json",
    "/assets/models/builtin/mini/a%5cb.json",
    "/assets/models/builtin/mini/%2e%2e%2f%2e%2e%2fx.json",
    "/assets/models/builtin/mini/x.txt",
    "/assets/models/other/mini/model.json",
    "/assets/models/builtin/.hidden/model.json",
    "/assets/models/builtin/mini/parts/evil.png",
    "/assets/models/builtin/mini/cross.json",
    "/assets/models/builtin/alias/secret.json",
    "/assets/models/user/linked/rig.json",
    "/assets/models/builtin/mini/parts/dir.png",
    "/assets/models/builtin/mini/missing.json",
    "/assets/models/builtin/mini/",
    "/assets/background/other.jpg",
    "/assets/voice/manifest.json",
    "/assets/x.json",
  ])("tr-asset-traversal: %s は 404", async (path) => {
    const { app } = await makeWorld();

    expect((await app.request(path)).status).toBe(404);
  });

  it.each(["../x.json", "a\u0000.json", "a\\b.json", "", "a//b.json", "./a.json", "%2e%2e/x.json", "%E0%A4%A.json"])(
    "tr-asset-traversal: asset-files は rest %j を null にする",
    async (rest) => {
      const { files } = await makeWorld();

      expect(await files.model("builtin", "mini", rest)).toBe(null);
    },
  );

  it("tr-asset-size: 上限ちょうどのファイルは返り、1 バイト超えるファイルは null", async () => {
    const { files } = await makeWorld(16);

    const exact = await files.model("builtin", "mini", "exact.json");

    expect(exact?.bytes.length).toBe(16);
    expect(await files.model("builtin", "mini", "big.json")).toBe(null);
  });
});
