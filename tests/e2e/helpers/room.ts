import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, test as base } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { DEFAULT_SETTINGS, EMPTY_STORE, MCP, MODEL_CATALOG, POSTAL, RELAY, UI_ATTRIBUTE, WEATHER } from "../../../src/contract/types";
import type { Json, StoreData } from "../../../src/contract/types";
import { materializeFixtureModel } from "../../helpers/model-fixtures";
import type { FixtureModelName } from "../../helpers/model-fixtures";
import { connectBot } from "./bot";
import type { Bot } from "./bot";
import { absentOrca, installFakeOrca } from "./fake-orca";
import type { FakeOrca, OrcaOptions } from "./fake-orca";
import type { Network, Stub } from "./network-preload";

const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..", "..");
const NETWORK_PRELOAD = join(import.meta.dirname, "network-preload.ts");
const STUBS_ENV = "CHARACTER_ROOM_E2E_STUBS";
const NETWORK_KEY = "__characterRoomE2eNetwork";
const DEFAULT_ASSET_ROOT = "assets";
const STORE_FILE = "store.json";
const USER_DATA_PREFIX = "character-room-e2e-";
const ABSENT_CLI_FILE = "orca-cli-absent";
const APP_ENTRY = "app://room/renderer/index.html";
const DEV_ENV = { assetRoot: "CHARACTER_ROOM_ASSET_ROOT", userData: "CHARACTER_ROOM_USER_DATA", orcaCli: "CHARACTER_ROOM_ORCA_CLI" } as const;

export const SEED_SETTINGS = { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, enabled: false } };

export const SEED_STORE: StoreData = { ...EMPTY_STORE, settings: SEED_SETTINGS };

export const STUB_FORECAST = { tempC: 18, humidityPct: 55, precipPct: 10, weatherCode: 1 } as const;

const HOURS_PER_DAY = 24;
const FORECAST_DAY = "2026-12-15";

const hourly = (value: number): number[] => Array.from({ length: HOURS_PER_DAY }, () => value);

const FORECAST_BODY = JSON.stringify({
  current: {
    time: `${FORECAST_DAY}T12:00`,
    temperature_2m: STUB_FORECAST.tempC,
    relative_humidity_2m: STUB_FORECAST.humidityPct,
    weather_code: STUB_FORECAST.weatherCode,
  },
  hourly: {
    time: Array.from({ length: HOURS_PER_DAY }, (_, hour) => `${FORECAST_DAY}T${String(hour).padStart(2, "0")}:00`),
    temperature_2m: hourly(STUB_FORECAST.tempC),
    weather_code: hourly(STUB_FORECAST.weatherCode),
    precipitation_probability: hourly(STUB_FORECAST.precipPct),
  },
});

const LAUNCH_STUBS: readonly Stub[] = [{ prefix: WEATHER.endpoint, status: 200, body: FORECAST_BODY }];

export type LaunchOptions = {
  readonly orca?: OrcaOptions;
  readonly store?: Partial<StoreData>;
  readonly rawStore?: Json;
  readonly userData?: string;
};

export type Room = {
  readonly electronApp: ElectronApplication;
  readonly page: Page;
  readonly userData: string;
  readonly problems: readonly string[];
  readonly orca: FakeOrca;
  setIdleSeconds(seconds: number): Promise<void>;
  windowVisible(): Promise<boolean>;
  openManually(): Promise<void>;
  resize(width: number, height: number): Promise<void>;
  readStore(): Promise<StoreData>;
  readToken(): Promise<string>;
  stubPostal(body: Json): Promise<void>;
  close(): Promise<void>;
};

export type UserDataSeed = {
  readonly models: readonly FixtureModelName[];
  readonly store?: object;
};

type Fixtures = {
  userDataFolder: () => Promise<string>;
  launchRoom: (options?: LaunchOptions) => Promise<Room>;
  connectBot: (port: number, token: string) => Promise<Bot>;
};

export const ui = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

export const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, RELAY.defaultHost, () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => done(port));
    });
  });

const assetRootOf = (): string => resolve(PROJECT_ROOT, process.env[DEV_ENV.assetRoot] ?? DEFAULT_ASSET_ROOT);

const stubIdle = (electronApp: ElectronApplication, seconds: number): Promise<void> =>
  electronApp.evaluate(({ powerMonitor }, idleSeconds) => {
    Object.defineProperty(powerMonitor, "getSystemIdleTime", { value: () => idleSeconds, configurable: true });
    Object.defineProperty(powerMonitor, "getSystemIdleState", { value: () => "active", configurable: true });
  }, seconds);

const stubFetch = (electronApp: ElectronApplication, entry: Stub): Promise<void> =>
  electronApp.evaluate(
    (_electron, { key, stub }) => {
      const network: Network = Reflect.get(globalThis, key);
      network.stubs.push(stub);
    },
    { key: NETWORK_KEY, stub: entry },
  );

const blockedRequests = (electronApp: ElectronApplication): Promise<readonly string[]> =>
  electronApp
    .evaluate((_electron, key) => {
      const network: Network = Reflect.get(globalThis, key);
      return [...network.blocked];
    }, NETWORK_KEY)
    .catch(() => []);

const storeJsonOf = (options: LaunchOptions): string => JSON.stringify(options.rawStore ?? { ...SEED_STORE, ...options.store });

export const prepareUserData = async (userData: string, seed: UserDataSeed): Promise<void> => {
  const modelsDir = join(userData, MODEL_CATALOG.userDir);
  await Promise.all(seed.models.map((name) => materializeFixtureModel(name, modelsDir)));
  await writeFile(join(userData, STORE_FILE), JSON.stringify(seed.store ?? SEED_STORE), "utf8");
};

export const test = base.extend<Fixtures>({
  userDataFolder: async ({}, use) => {
    const folders: string[] = [];
    await use(async () => {
      const folder = await mkdtemp(join(tmpdir(), USER_DATA_PREFIX));
      folders.push(folder);
      return folder;
    });
    await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })));
  },
  launchRoom: async ({ userDataFolder }, use) => {
    const disposers: (() => Promise<void>)[] = [];
    const apps: ElectronApplication[] = [];
    const closedApps = new Set<ElectronApplication>();
    const blocked: string[] = [];
    const closeApp = async (electronApp: ElectronApplication): Promise<void> => {
      if (closedApps.has(electronApp)) return;
      closedApps.add(electronApp);
      blocked.push(...(await blockedRequests(electronApp)));
      await electronApp.close().catch(() => undefined);
    };

    await use(async (options = {}) => {
      const userData = options.userData ?? (await userDataFolder());
      if (options.userData === undefined) await writeFile(join(userData, STORE_FILE), storeJsonOf(options), "utf8");
      const orca = options.orca === undefined ? absentOrca : await installFakeOrca(options.orca);
      disposers.push(orca.dispose);
      const electronApp = await _electron.launch({
        args: ["-r", NETWORK_PRELOAD, PROJECT_ROOT],
        cwd: PROJECT_ROOT,
        chromiumSandbox: true,
        env: {
          ...process.env,
          [DEV_ENV.userData]: userData,
          [DEV_ENV.assetRoot]: assetRootOf(),
          [DEV_ENV.orcaCli]: orca.binPath ?? join(userData, ABSENT_CLI_FILE),
          [STUBS_ENV]: JSON.stringify(LAUNCH_STUBS),
        },
      });
      apps.push(electronApp);
      await stubIdle(electronApp, 0);
      const page = await electronApp.firstWindow();
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`);
      });
      await page.waitForURL(APP_ENTRY);
      return {
        electronApp,
        page,
        userData,
        problems,
        orca,
        setIdleSeconds: (seconds) => stubIdle(electronApp, seconds),
        windowVisible: () =>
          electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((window: { isVisible(): boolean }) => window.isVisible())),
        openManually: () =>
          electronApp.evaluate(({ app }) => {
            app.emit("activate");
          }),
        resize: async (width, height) => {
          await electronApp.evaluate(
            ({ BrowserWindow }, size) => {
              BrowserWindow.getAllWindows()[0]?.setContentSize(size.width, size.height);
            },
            { width, height },
          );
          await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
        },
        readStore: async () => JSON.parse(await readFile(join(userData, STORE_FILE), "utf8")),
        readToken: async () => (await readFile(join(userData, MCP.tokenFile), "utf8")).trim(),
        stubPostal: (body) => stubFetch(electronApp, { prefix: POSTAL.endpoint, status: 200, body: JSON.stringify(body) }),
        close: () => closeApp(electronApp),
      };
    });

    try {
      await Promise.all(apps.map(closeApp));
      expect(blocked, "外部への要求が差し替えられずに出ようとした").toEqual([]);
    } finally {
      for (const dispose of disposers.toReversed()) await dispose();
    }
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
