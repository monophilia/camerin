import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, test as base } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { APP_PROTOCOL, DEFAULT_SETTINGS, DEV_ENV, EMPTY_STORE, MCP, UI_ATTRIBUTE } from "../../../src/contract/types";
import type { StoreData } from "../../../src/contract/types";
import { connectBot } from "./bot";
import type { Bot } from "./bot";

const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..", "..");
const FIXTURE_ASSET_ROOT = join("tests", "fixtures", "assets-meshopt");
const STORE_FILE = "store.json";
const USER_DATA_PREFIX = "character-room-e2e-";

const SEED_STORE: StoreData = {
  ...EMPTY_STORE,
  settings: { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, enabled: false } },
};

export type Room = {
  readonly electronApp: ElectronApplication;
  readonly page: Page;
  readonly userData: string;
  readonly problems: readonly string[];
  setIdleSeconds(seconds: number): Promise<void>;
  windowVisible(): Promise<boolean>;
  openManually(): Promise<void>;
  readStore(): Promise<StoreData>;
  readToken(): Promise<string>;
};

type Fixtures = {
  launchRoom: () => Promise<Room>;
  connectBot: (port: number, token: string) => Promise<Bot>;
};

export const ui = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

export const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, MCP.host, () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => done(port));
    });
  });

const assetRootOf = (): string => resolve(PROJECT_ROOT, process.env[DEV_ENV.assetRoot] ?? FIXTURE_ASSET_ROOT);

const stubIdle = (electronApp: ElectronApplication, seconds: number): Promise<void> =>
  electronApp.evaluate(({ powerMonitor }, idleSeconds) => {
    Object.defineProperty(powerMonitor, "getSystemIdleTime", { value: () => idleSeconds, configurable: true });
    Object.defineProperty(powerMonitor, "getSystemIdleState", { value: () => "active", configurable: true });
  }, seconds);

export const test = base.extend<Fixtures>({
  launchRoom: async ({}, use) => {
    const disposers: (() => Promise<void>)[] = [];
    await use(async () => {
      const userData = await mkdtemp(join(tmpdir(), USER_DATA_PREFIX));
      disposers.push(() => rm(userData, { recursive: true, force: true }));
      await writeFile(join(userData, STORE_FILE), JSON.stringify(SEED_STORE), "utf8");
      const electronApp = await _electron.launch({
        args: [PROJECT_ROOT],
        cwd: PROJECT_ROOT,
        chromiumSandbox: true,
        env: { ...process.env, [DEV_ENV.userData]: userData, [DEV_ENV.assetRoot]: assetRootOf() },
      });
      disposers.push(() => electronApp.close().catch(() => undefined));
      await stubIdle(electronApp, 0);
      const page = await electronApp.firstWindow();
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`);
      });
      await page.waitForURL(APP_PROTOCOL.entry);
      return {
        electronApp,
        page,
        userData,
        problems,
        setIdleSeconds: (seconds) => stubIdle(electronApp, seconds),
        windowVisible: () =>
          electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((window) => window.isVisible())),
        openManually: () =>
          electronApp.evaluate(({ app }) => {
            app.emit("activate");
          }),
        readStore: async () => JSON.parse(await readFile(join(userData, STORE_FILE), "utf8")),
        readToken: async () => (await readFile(join(userData, MCP.tokenFile), "utf8")).trim(),
      };
    });
    for (const dispose of disposers.toReversed()) await dispose();
  },
  connectBot: async ({}, use) => {
    const bots: Bot[] = [];
    await use(async (port, token) => {
      const bot = await connectBot(port, token);
      bots.push(bot);
      return bot;
    });
    await Promise.all(bots.map((bot) => bot.close().catch(() => undefined)));
  },
});

export { expect };
export type { Bot };
