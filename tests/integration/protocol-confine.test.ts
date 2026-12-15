import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { confineToRoot, resolveAppPath } from "../../src/main/app/protocol";

vi.mock("electron", () => ({ app: {}, net: {}, protocol: {} }));

const EVIL_URL = "app://room/models/user/a/parts/evil.png";
const LINKED_MODEL_URL = "app://room/models/user/linked/rig.json";
const ALIAS_MODEL_URL = "app://room/models/user/alias/parts/ok.png";
const VOICE_LINK_URL = "app://room/assets/voice/x.wav";
const NORMAL_URL = "app://room/models/user/a/parts/ok.png";
const DIRECTORY_URL = "app://room/models/user/a/parts/dir.png";
const MISSING_URL = "app://room/models/user/a/parts/missing.png";

const makeWorld = async () => {
  const base = await mkdtemp(join(tmpdir(), "character-room-protocol-"));
  onTestFinished(() => rm(base, { recursive: true, force: true }));
  const roots = {
    renderer: join(base, "renderer"),
    assets: join(base, "assets"),
    builtinModels: join(base, "assets", "models"),
    userModels: join(base, "userData", "models"),
  };
  const outside = join(base, "outside");
  const modelA = join(roots.userModels, "a");
  const normalFile = join(modelA, "parts", "ok.png");
  await Promise.all([
    mkdir(join(outside, "folder"), { recursive: true }),
    mkdir(join(modelA, "parts", "dir.png"), { recursive: true }),
    mkdir(join(roots.assets, "voice"), { recursive: true }),
  ]);
  await Promise.all([
    writeFile(join(outside, "secret.png"), "secret"),
    writeFile(join(outside, "folder", "rig.json"), "{}"),
    writeFile(normalFile, "ok"),
  ]);
  await Promise.all([
    symlink(join(outside, "secret.png"), join(modelA, "parts", "evil.png")),
    symlink(join(outside, "folder"), join(roots.userModels, "linked")),
    symlink(modelA, join(roots.userModels, "alias")),
    symlink(join(outside, "secret.png"), join(roots.assets, "voice", "x.wav")),
  ]);
  const confined = async (url: string): Promise<string | null> => {
    const resolved = resolveAppPath(url, roots);
    return resolved.ok ? confineToRoot(resolved.value.root, resolved.value.scope, resolved.value.target) : null;
  };
  return { confined, normalReal: await realpath(normalFile) };
};

describe("confineToRoot", () => {
  it("ti-protocol-confine: 外のファイルを指すリンク・外や別のモデルを指すモデルのフォルダのリンクは null（404）、ふつうのファイルは実パスを返す", async () => {
    const { confined, normalReal } = await makeWorld();

    expect([
      await confined(EVIL_URL),
      await confined(LINKED_MODEL_URL),
      await confined(ALIAS_MODEL_URL),
      await confined(VOICE_LINK_URL),
      await confined(NORMAL_URL),
    ]).toEqual([null, null, null, null, normalReal]);
  });

  it("フォルダを指すパスと、無いファイルは null（404）", async () => {
    const { confined } = await makeWorld();

    expect([await confined(DIRECTORY_URL), await confined(MISSING_URL)]).toEqual([null, null]);
  });
});
