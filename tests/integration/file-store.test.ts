import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { DEFAULT_SETTINGS, EMPTY_STORE } from "../../src/contract/types";
import type { StoreData } from "../../src/contract/types";
import { createFileStore } from "../../src/main/adapters/file-store";
import { observeFileSyncs } from "../helpers/file-sync";

const STORE_FILE = "store.json";

const saved: StoreData = {
  ...EMPTY_STORE,
  schedule: [{ id: "s1", date: "2026-12-15", time: "09:00", title: "歯医者", category: "私用", done: false }],
};

const LEGACY_SETTINGS = Object.fromEntries(Object.entries(DEFAULT_SETTINGS).filter(([key]) => key !== "display"));

const LEGACY_LOGIN = { streakDays: 3, lastClaimDate: "2026-12-14" };

const LEGACY_STORE = { ...saved, settings: LEGACY_SETTINGS, login: LEGACY_LOGIN };

const LEGACY_BROKEN_STORE = { ...LEGACY_STORE, schedule: [{ id: "s1" }] };

type ReadResult = Awaited<ReturnType<ReturnType<typeof createFileStore>["read"]>>;

const loadedStore = (result: ReadResult): StoreData | null => (result.ok ? result.value : null);

const startingStore = (result: ReadResult): StoreData | "store-io" => (result.ok ? (result.value ?? EMPTY_STORE) : result.code);

const makeDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-file-store-"));
  onTestFinished(async () => {
    await chmod(dir, 0o700);
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
};

const isBackup = (name: string): boolean => name.startsWith("store.corrupt-") && name.endsWith(".json");

describe("createFileStore", () => {
  it("ts-file-store-roundtrip: 書いた保存データを読み戻せる。ファイルが無い時は null", async () => {
    const empty = createFileStore(await makeDir());
    const store = createFileStore(await makeDir());

    expect(await store.write(saved)).toEqual({ ok: true, value: true });
    expect([await empty.read(), await store.read()]).toEqual([
      { ok: true, value: null },
      { ok: true, value: saved },
    ]);
  });

  it.each([
    { name: "JSON として読めない", content: "{not json" },
    { name: "保存データの型ガードを通らない", content: JSON.stringify({ ...EMPTY_STORE, version: 2 }) },
  ])("ts-file-store-corrupt: $name ファイルは退避して null を返し、元の内容は退避先に残る", async ({ content }) => {
    const dir = await makeDir();
    await writeFile(join(dir, STORE_FILE), content, "utf8");
    const store = createFileStore(dir);

    const result = await store.read();
    const names = await readdir(dir);
    const backups = names.filter(isBackup);
    const kept = await Promise.all(backups.map((name) => readFile(join(dir, name), "utf8")));

    expect([result, backups.length]).toEqual([{ ok: true, value: null }, 1]);
    expect(kept).toEqual([content]);
    expect(names).not.toContain(STORE_FILE);
  });

  it("ti-file-store-legacy: login の欄を持ち display の無い store.json は、退避せずに読み込み、次の保存で login が消える", async () => {
    const dir = await makeDir();
    await writeFile(join(dir, STORE_FILE), JSON.stringify(LEGACY_STORE), "utf8");
    const store = createFileStore(dir);

    const loaded = loadedStore(await store.read());
    await store.write(loaded ?? EMPTY_STORE);
    const corruptFiles = (await readdir(dir)).filter(isBackup);
    const savedKeys = Object.keys(JSON.parse(await readFile(join(dir, STORE_FILE), "utf8")));

    expect({ corruptFiles, loadedSchedule: loaded?.schedule.length, savedHasLogin: savedKeys.includes("login") }).toEqual({
      corruptFiles: [],
      loadedSchedule: 1,
      savedHasLogin: false,
    });
  });

  it("ti-file-store-corrupt: 正規化しても形の合わない store.json は、store.corrupt-<ms>.json へ退避して空の保存データで始まる", async () => {
    const dir = await makeDir();
    await writeFile(join(dir, STORE_FILE), JSON.stringify(LEGACY_BROKEN_STORE), "utf8");
    const store = createFileStore(dir);

    const starting = startingStore(await store.read());
    const corruptFiles = (await readdir(dir)).filter(isBackup);

    expect({ corruptCount: corruptFiles.length, store: starting }).toEqual({ corruptCount: 1, store: EMPTY_STORE });
  });

  it("ts-file-store-durable: 保存は、一時ファイルを同期（fsync）してから store.json へ置き換える", async () => {
    const dir = await makeDir();
    const listings = await observeFileSyncs(dir);
    const store = createFileStore(dir);

    await store.write(saved);

    expect(listings).toHaveLength(1);
    expect(listings[0]?.some((name) => name.startsWith(`${STORE_FILE}.`) && name.endsWith(".tmp"))).toBe(true);
    expect(listings[0]).not.toContain(STORE_FILE);
    expect(await readdir(dir)).toEqual([STORE_FILE]);
    expect(await store.read()).toEqual({ ok: true, value: saved });
  });

  it("ts-file-store-io: 書き込めないフォルダへの書き込みは store-io。元のファイルは読み戻せる", async () => {
    const dir = await makeDir();
    await createFileStore(dir).write(saved);
    await chmod(dir, 0o500);
    const readonlyStore = createFileStore(dir);

    expect(await readonlyStore.write(EMPTY_STORE)).toEqual({ ok: false, code: "store-io" });
    expect(await readonlyStore.read()).toEqual({ ok: true, value: saved });
  });
});
