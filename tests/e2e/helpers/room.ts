import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron, expect, test as base } from "@playwright/test";
import type { ElectronApplication, Page } from "@playwright/test";
import { APP_PROTOCOL, DEFAULT_SETTINGS, DEV_ENV, EMPTY_STORE, MCP, UI_ATTRIBUTE, WEATHER } from "../../../src/contract/types";
import type { StoreData } from "../../../src/contract/types";
import { connectBot } from "./bot";
import type { Bot } from "./bot";

const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..", "..");
const DEFAULT_ASSET_ROOT = "assets";
const STORE_FILE = "store.json";
const USER_DATA_PREFIX = "character-room-e2e-";

const SEED_STORE: StoreData = {
  ...EMPTY_STORE,
  settings: { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, enabled: false } },
};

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

export type Room = {
  readonly electronApp: ElectronApplication;
  readonly page: Page;
  readonly userData: string;
  readonly problems: readonly string[];
  setIdleSeconds(seconds: number): Promise<void>;
  windowVisible(): Promise<boolean>;
  openManually(): Promise<void>;
  resize(width: number, height: number): Promise<void>;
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

const assetRootOf = (): string => resolve(PROJECT_ROOT, process.env[DEV_ENV.assetRoot] ?? DEFAULT_ASSET_ROOT);

const stubIdle = (electronApp: ElectronApplication, seconds: number): Promise<void> =>
  electronApp.evaluate(({ powerMonitor }, idleSeconds) => {
    Object.defineProperty(powerMonitor, "getSystemIdleTime", { value: () => idleSeconds, configurable: true });
    Object.defineProperty(powerMonitor, "getSystemIdleState", { value: () => "active", configurable: true });
  }, seconds);

const stubWeather = (electronApp: ElectronApplication): Promise<void> =>
  electronApp.evaluate(
    (_electron, { endpoint, body }) => {
      const realFetch = globalThis.fetch;
      Object.defineProperty(globalThis, "fetch", {
        configurable: true,
        writable: true,
        value: (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> => {
          const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
          return url.startsWith(endpoint)
            ? Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "application/json" } }))
            : realFetch(input, init);
        },
      });
    },
    { endpoint: WEATHER.endpoint, body: FORECAST_BODY },
  );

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
      await stubWeather(electronApp);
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
