import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, test as base } from "@playwright/test";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { DEFAULT_SETTINGS, EMPTY_STORE, MCP, MODEL_CATALOG, POSTAL, RELAY, RELAY_ENV, UI_ATTRIBUTE, WEATHER, WINDOW } from "../../../src/contract/types";
import type { Json, StoreData } from "../../../src/contract/types";
import type { CamerinTestHook } from "../../../src/renderer/platform/web";
import { materializeFixtureModel } from "../../helpers/model-fixtures";
import type { FixtureModelName } from "../../helpers/model-fixtures";
import { connectBot } from "./bot";
import type { Bot } from "./bot";
import { absentOrca, installFakeOrca } from "./fake-orca";
import type { FakeOrca, OrcaOptions } from "./fake-orca";
import type { Stub } from "./network-preload";

const PROJECT_ROOT = resolve(import.meta.dirname, "..", "..", "..");
const NETWORK_PRELOAD = join(import.meta.dirname, "network-preload.ts");
const RELAY_ENTRY = join(PROJECT_ROOT, "src", "main", "app", "relay-entry.ts");
const RELAY_BUNDLE = join(PROJECT_ROOT, "dist", "relay", "relay.js");
const WEB_ROOT = join(PROJECT_ROOT, "dist", "renderer-e2e");
const WEB_INDEX = "index.html";
const NETWORK_ENV = { stubsFile: "CAMERIN_E2E_STUBS_FILE", blockedFile: "CAMERIN_E2E_BLOCKED_FILE" } as const;
const STUBS_FILE = "stubs.json";
const BLOCKED_FILE = "blocked.log";
const DEFAULT_ASSET_ROOT = "assets";
const STORE_FILE = "store.json";
const USER_DATA_PREFIX = "character-room-e2e-";
const NETWORK_DIR_PREFIX = "camerin-e2e-network-";
const ABSENT_CLI_FILE = "orca-cli-absent";
const RELAY_HOST = RELAY.defaultHost;
const RELAY_START_TIMEOUT_MS = 20000;
const RELAY_STOP_TIMEOUT_MS = RELAY.shutdownGraceMs * 2;
const HEALTH_POLL_MS = 25;
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5, retryDelay: 50 } as const;
const RELAY_ENV_NAMES: readonly string[] = Object.values(RELAY_ENV);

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

export type WindowCalls = Pick<CamerinTestHook["calls"], "showWindow" | "hideWindow">;

export type Room = {
  readonly page: Page;
  readonly userData: string;
  readonly relayPort: number;
  readonly problems: readonly string[];
  readonly orca: FakeOrca;
  setIdleSeconds(seconds: number): Promise<void>;
  windowCalls(): Promise<WindowCalls>;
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

type RelayExit = { readonly code: number | null; readonly signal: NodeJS.Signals | null };

type RelayProcess = {
  readonly port: number;
  readonly baseUrl: string;
  readonly clientToken: string;
  stop(): Promise<RelayExit>;
};

type RelayLaunch = { readonly userData: string; readonly networkDir: string; readonly orcaCli: string };

type Session = {
  readonly relay: RelayProcess;
  readonly context: BrowserContext;
  readonly networkDir: string;
  readonly pageBlocked: readonly string[];
};

export const ui = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

export const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", fail);
    probe.listen(0, RELAY_HOST, () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => done(port));
    });
  });

const assetRootOf = (): string => resolve(PROJECT_ROOT, process.env[RELAY_ENV.assetRoot] ?? DEFAULT_ASSET_ROOT);

const inheritedEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([name]) => !RELAY_ENV_NAMES.includes(name)));

const writeStubs = async (networkDir: string, stubs: readonly Stub[]): Promise<void> => {
  const target = join(networkDir, STUBS_FILE);
  const staged = `${target}.staged`;
  await writeFile(staged, JSON.stringify(stubs), "utf8");
  await rename(staged, target);
};

const relayBlocked = async (networkDir: string): Promise<readonly string[]> => {
  const text = await readFile(join(networkDir, BLOCKED_FILE), "utf8").catch(() => "");
  return text.split("\n").filter((line) => line !== "");
};

const healthy = (baseUrl: string): Promise<boolean> =>
  fetch(`${baseUrl}${RELAY.healthPath}`).then(
    (response) => response.ok,
    () => false,
  );

const waitUntilHealthy = async (baseUrl: string, deadline: number, gaveUp: AbortSignal): Promise<boolean> => {
  if (await healthy(baseUrl)) return true;
  if (gaveUp.aborted || Date.now() >= deadline) return false;
  await delay(HEALTH_POLL_MS);
  return waitUntilHealthy(baseUrl, deadline, gaveUp);
};

const startRelay = async ({ userData, networkDir, orcaCli }: RelayLaunch): Promise<RelayProcess> => {
  const port = await freePort();
  const baseUrl = `http://${RELAY_HOST}:${port}`;
  const relayScript = existsSync(RELAY_BUNDLE) ? RELAY_BUNDLE : RELAY_ENTRY;
  const child = spawn("bun", ["--preload", NETWORK_PRELOAD, relayScript], {
    cwd: PROJECT_ROOT,
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...inheritedEnv(),
      [RELAY_ENV.dataDir]: userData,
      [RELAY_ENV.assetRoot]: assetRootOf(),
      [RELAY_ENV.host]: RELAY_HOST,
      [RELAY_ENV.port]: String(port),
      [RELAY_ENV.orcaCli]: orcaCli,
      [RELAY_ENV.webRoot]: WEB_ROOT,
      [NETWORK_ENV.stubsFile]: join(networkDir, STUBS_FILE),
      [NETWORK_ENV.blockedFile]: join(networkDir, BLOCKED_FILE),
    },
  });
  const stderr: string[] = [];
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => stderr.push(chunk));
  const exitWatch = new AbortController();
  const exited = new Promise<RelayExit>((done) => {
    child.once("exit", (code, signal) => {
      exitWatch.abort();
      done({ code, signal });
    });
    child.once("error", (error) => {
      stderr.push(`${error.message}\n`);
      exitWatch.abort();
      done({ code: null, signal: null });
    });
  });
  const stop = async (): Promise<RelayExit> => {
    child.kill("SIGTERM");
    const settled = await Promise.race([exited, delay(RELAY_STOP_TIMEOUT_MS).then(() => null)]);
    if (settled !== null) return settled;
    child.kill("SIGKILL");
    return exited;
  };

  const ready = await waitUntilHealthy(baseUrl, Date.now() + RELAY_START_TIMEOUT_MS, exitWatch.signal);
  if (!ready) {
    const exit = await stop();
    throw new Error(`中継サーバーが起動しなかった（code ${exit.code}、signal ${exit.signal}）: ${stderr.join("")}`);
  }
  const clientToken = (await readFile(join(userData, RELAY.clientTokenFile), "utf8")).trim();
  return { port, baseUrl, clientToken, stop };
};

const roomUrl = (relay: RelayProcess): string => {
  const fragment = new URLSearchParams({ relay: relay.baseUrl, token: relay.clientToken });
  return `${relay.baseUrl}/${WEB_INDEX}#${fragment.toString()}`;
};

const openContext = async (browser: Browser, relay: RelayProcess, pageBlocked: string[]): Promise<BrowserContext> => {
  const context = await browser.newContext({ viewport: { width: WINDOW.widthPx, height: WINDOW.heightPx } });
  const relayHost = new URL(relay.baseUrl).host;
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (new URL(url).host === relayHost) return route.continue();
    pageBlocked.push(url);
    return route.abort("blockedbyclient");
  });
  return context;
};

const windowCallsOf = (page: Page): Promise<WindowCalls> =>
  page.evaluate(() => {
    const hook = window.__camerinTest;
    if (hook === undefined) throw new Error("__camerinTest が無い");
    return { showWindow: [...hook.calls.showWindow], hideWindow: [...hook.calls.hideWindow] };
  });

const emitIdle = (page: Page, idleSeconds: number): Promise<void> =>
  page.evaluate(
    (sample) => {
      const hook = window.__camerinTest;
      if (hook === undefined) throw new Error("__camerinTest が無い");
      hook.emitPresence(sample);
    },
    { idleSeconds, locked: false, onBattery: false },
  );

const emitTrayOpen = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const hook = window.__camerinTest;
    if (hook === undefined) throw new Error("__camerinTest が無い");
    hook.emitTray("open");
  });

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
    await Promise.all(folders.map((folder) => rm(folder, RM_OPTIONS)));
  },
  launchRoom: async ({ browser, userDataFolder }, use) => {
    const disposers: (() => Promise<void>)[] = [];
    const relays: RelayProcess[] = [];
    const sessions: Session[] = [];
    const closedSessions = new Set<Session>();
    const blocked: string[] = [];
    const exits: RelayExit[] = [];
    const stoppedRelays = new Set<RelayProcess>();
    const stopRelay = async (relay: RelayProcess): Promise<void> => {
      if (stoppedRelays.has(relay)) return;
      stoppedRelays.add(relay);
      exits.push(await relay.stop());
    };
    const closeSession = async (session: Session): Promise<void> => {
      if (closedSessions.has(session)) return;
      closedSessions.add(session);
      await session.context.close().catch(() => undefined);
      await stopRelay(session.relay);
      blocked.push(...session.pageBlocked, ...(await relayBlocked(session.networkDir)));
    };

    await use(async (options = {}) => {
      const userData = options.userData ?? (await userDataFolder());
      if (options.userData === undefined) await writeFile(join(userData, STORE_FILE), storeJsonOf(options), "utf8");
      const orca = options.orca === undefined ? absentOrca : await installFakeOrca(options.orca);
      disposers.push(orca.dispose);
      const networkDir = await mkdtemp(join(tmpdir(), NETWORK_DIR_PREFIX));
      disposers.push(() => rm(networkDir, RM_OPTIONS));
      const stubs: Stub[] = [...LAUNCH_STUBS];
      await writeStubs(networkDir, stubs);
      const relay = await startRelay({ userData, networkDir, orcaCli: orca.binPath ?? join(userData, ABSENT_CLI_FILE) });
      relays.push(relay);
      const pageBlocked: string[] = [];
      const context = await openContext(browser, relay, pageBlocked);
      const session: Session = { relay, context, networkDir, pageBlocked };
      sessions.push(session);
      const page = await context.newPage();
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") problems.push(`console: ${message.text()}`);
      });
      await page.goto(roomUrl(relay));
      await page.waitForFunction(() => window.__camerinTest !== undefined);
      return {
        page,
        userData,
        relayPort: relay.port,
        problems,
        orca,
        setIdleSeconds: (seconds) => emitIdle(page, seconds),
        windowCalls: () => windowCallsOf(page),
        openManually: () => emitTrayOpen(page),
        resize: async (width, height) => {
          await page.setViewportSize({ width, height });
          await expect.poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual([width, height]);
        },
        readStore: async () => JSON.parse(await readFile(join(userData, STORE_FILE), "utf8")),
        readToken: async () => (await readFile(join(userData, MCP.tokenFile), "utf8")).trim(),
        stubPostal: async (body) => {
          stubs.push({ prefix: POSTAL.endpoint, status: 200, body: JSON.stringify(body) });
          await writeStubs(networkDir, stubs);
        },
        close: () => closeSession(session),
      };
    });

    const stopRemainingRelays = async (): Promise<void> => {
      await Promise.allSettled(sessions.map(closeSession));
      await Promise.allSettled(relays.map(stopRelay));
    };

    try {
      await stopRemainingRelays();
      expect(blocked, "外部への要求が差し替えられずに出ようとした").toEqual([]);
      expect(exits, "中継サーバーが SIGTERM で終了コード 0 で終わらなかった").toEqual(relays.map(() => ({ code: 0, signal: null })));
    } finally {
      await stopRemainingRelays();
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
