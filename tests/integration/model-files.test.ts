import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createModelFolderPort, listModelDirs, openModelFolder } from "../../src/main/adapters/model-files";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tempBase = (): string => {
  const base = mkdtempSync(join(tmpdir(), "model-files-"));
  tempDirs.push(base);
  return base;
};

const plantFile = (path: string, content: string): void => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
};

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

const FAILED = { ok: false, code: "model-folder-failed" } as const;

describe("listModelDirs", () => {
  it("ti-model-files-list: フォルダとフォルダを指すリンクだけを UTF-16 の昇順で返し、隠しフォルダ・ファイル・先の無いリンクは返さず、根が無ければ作らずに空を返す", async () => {
    const base = tempBase();
    const root = join(base, "models");
    mkdirSync(join(root, "a"), { recursive: true });
    mkdirSync(join(root, ".hidden"));
    writeFileSync(join(root, "note.txt"), "note");
    symlinkSync(join(root, "a"), join(root, "link"));
    symlinkSync(join(base, "nowhere"), join(root, "missing"));
    const absentRoot = join(base, "user-models");
    const mixedCaseRoot = join(base, "mixed");
    for (const name of ["c", "B", "a"]) mkdirSync(join(mixedCaseRoot, name), { recursive: true });

    expect(await listModelDirs(root)).toEqual(["a", "link"]);
    expect(await listModelDirs(mixedCaseRoot)).toEqual(["B", "a", "c"]);
    expect(await listModelDirs(absentRoot)).toEqual([]);
    expect(existsSync(absentRoot)).toBe(false);
  });
});

describe("createModelFolderPort", () => {
  const outsideLayout = (): string => {
    const base = tempBase();
    const models = join(base, "models");
    const outside = join(base, "outside");
    mkdirSync(join(models, "a"), { recursive: true });
    mkdirSync(outside);
    symlinkSync(outside, join(models, "out"));
    symlinkSync(join(models, "a"), join(models, "alias"));
    return models;
  };

  it("ti-model-files-outside: 根の外を指すリンクと、根の中の別のフォルダを指すリンクは insideRoot が false で、実フォルダは true", async () => {
    const models = outsideLayout();
    const insideOf = (name: string): Promise<boolean> => createModelFolderPort(models, name).insideRoot();

    expect([await insideOf("out"), await insideOf("alias"), await insideOf("a")]).toEqual([false, false, true]);
  });

  it("ti-model-files-read: maxBytes ちょうどは ok、1 バイト超は中身を返さず too-large と大きさ、無いファイル・フォルダ・モデルのフォルダの外へ出る経路は missing", async () => {
    const base = tempBase();
    const models = join(base, "models");
    const outside = join(base, "outside");
    const MAX = 4;
    plantFile(join(models, "a", "exact.bin"), "abcd");
    plantFile(join(models, "a", "over.bin"), "abcde");
    plantFile(join(models, "a", "parts", "inner.bin"), "ok");
    plantFile(join(models, "b", "neighbor.bin"), "x");
    plantFile(join(outside, "secret.txt"), "x");
    symlinkSync(join(outside, "secret.txt"), join(models, "a", "leak.bin"));
    symlinkSync(outside, join(models, "a", "leak-dir"));
    const port = createModelFolderPort(models, "a");

    const exact = await port.read("exact.bin", MAX);
    const over = await port.read("over.bin", MAX);
    const outsideLink = await port.read("leak.bin", MAX);

    expect([exact.kind, over.kind, outsideLink.kind]).toEqual(["ok", "too-large", "missing"]);
    expect(exact).toEqual({ kind: "ok", bytes: bytesOf("abcd") });
    expect(over).toEqual({ kind: "too-large", size: 5 });
    expect(await port.read("parts/inner.bin", MAX)).toEqual({ kind: "ok", bytes: bytesOf("ok") });
    expect(await port.read("absent.bin", MAX)).toEqual({ kind: "missing" });
    expect(await port.read("parts", MAX)).toEqual({ kind: "missing" });
    expect(await port.read("leak-dir/secret.txt", MAX)).toEqual({ kind: "missing" });
    expect(await port.read("../b/neighbor.bin", MAX)).toEqual({ kind: "missing" });
  });
});

describe("openModelFolder", () => {
  it("ti-model-folder-open: フォルダを作ってから開く口を呼び、空文字なら ok、空でない文字列か例外か作れないときは model-folder-failed", async () => {
    const base = tempBase();
    const dir = join(base, "user", "models");
    const calls: { readonly path: string; readonly existed: boolean }[] = [];
    const okOpener = async (path: string): Promise<string> => {
      calls.push({ path, existed: existsSync(path) });
      return "";
    };
    const failingOpener = async (): Promise<string> => "could not open";
    const throwingOpener = async (): Promise<string> => {
      throw new Error("shell unavailable");
    };
    const blocker = join(base, "blocker");
    writeFileSync(blocker, "file");

    expect([await openModelFolder(dir, okOpener), await openModelFolder(dir, failingOpener)]).toEqual([{ ok: true, value: true }, FAILED]);
    expect(calls).toEqual([{ path: dir, existed: true }]);
    expect(await openModelFolder(dir, throwingOpener)).toEqual(FAILED);
    expect(await openModelFolder(join(blocker, "models"), okOpener)).toEqual(FAILED);
    expect(calls).toHaveLength(1);
  });
});
