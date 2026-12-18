import { mkdir, truncate, writeFile } from "node:fs/promises";
import { release } from "node:os";
import { join } from "node:path";
import { HUD_LAYOUT, IRODORI, IRODORI_MODEL, IRODORI_PLATFORMS, IRODORI_RUNTIMES, POSTAL, TTS_PHASE_MESSAGES, UI_MARKS, UI_MESSAGES, WINDOW } from "../../src/contract/types";
import type { Json } from "../../src/contract/types";
import { closePanel, openPanel, openSettingsTab, showRoom } from "./helpers/flow";
import { rectOf } from "./helpers/layout-probe";
import { STUB_FORECAST, expect, prepareUserData, test, ui } from "./helpers/room";

const PREFECTURE = "大阪府";
const POSTAL_NUMBER = "1000001";
const PLACE_LABEL = "千代田区千代田";
const SEARCH_WAIT_MS = 15000;

const POSTAL_BODY: Json = {
  response: {
    location: [
      {
        city: "千代田区",
        city_kana: "ちよだく",
        town: "千代田",
        town_kana: "ちよだ",
        x: "139.753336",
        y: "35.684473",
        prefecture: "東京都",
        postal: POSTAL_NUMBER,
      },
    ],
  },
};

test("te-place-settings: 設定で大阪府を選ぶと天気ウィジェットの都市名が大阪府になる。郵便番号 1000001（応答は差し替え）で検索すると都市名が千代田区千代田になり、出典の文が見える", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page, problems } = room;
  const widget = page.locator(ui(UI_MARKS.weatherWidget));
  await showRoom(room);
  await room.stubPostal(POSTAL_BODY);
  await expect(widget).toContainText(`${STUB_FORECAST.tempC}°C`);

  const panel = await openPanel(room, "settings");
  await expect(panel.locator(ui(UI_MARKS.postalCredit))).toHaveText(POSTAL.credit);
  await panel.locator(ui(UI_MARKS.prefectureSelect)).selectOption({ label: PREFECTURE });
  await expect(widget).toContainText(PREFECTURE);
  await expect(panel.locator(ui(UI_MARKS.placeCurrent))).toHaveText(PREFECTURE);
  const prefectureLabel = await widget.locator(".weather-city").textContent();

  await panel.locator(ui(UI_MARKS.postalInput)).fill(POSTAL_NUMBER);
  await panel.locator(ui(UI_MARKS.postalSearch)).click();
  await expect(widget).toContainText(PLACE_LABEL, { timeout: SEARCH_WAIT_MS });
  await expect(panel.locator(ui(UI_MARKS.placeCurrent))).toHaveText(PLACE_LABEL);
  const postalLabel = await widget.locator(".weather-city").textContent();
  const credit = await panel.locator(ui(UI_MARKS.postalCredit)).textContent();

  expect({ prefectureLabel, postalLabel, credit, saved: (await room.readStore()).settings.weather.cityLabel, problems }).toEqual({
    prefectureLabel: PREFECTURE,
    postalLabel: PLACE_LABEL,
    credit: POSTAL.credit,
    saved: PLACE_LABEL,
    problems: [],
  });
});

test("te-tts-settings: 設定の音声のタブでエンジンを Irodori-TTS にすると、Irodori-TTS の状態（未導入）・利用の条件・同意のチェックが見え、AivisSpeech の欄は隠れ、同意するまで取得のボタンを押せない（取得は始めない）", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { problems } = room;
  await showRoom(room);

  const panel = await openSettingsTab(room, "voice");
  const engine = panel.locator(ui(UI_MARKS.ttsEngineSelect));
  const status = panel.locator(ui(UI_MARKS.ttsInstallStatus));
  const ethics = panel.locator(ui(UI_MARKS.ttsEthics));
  const consent = panel.locator(ui(UI_MARKS.ttsConsent));
  const start = panel.locator(ui(UI_MARKS.ttsInstallStart));
  const aivisPath = panel.locator('input[name="voice-engine-path"]');

  await expect(engine).toBeVisible();
  await expect(aivisPath).toBeVisible();
  await expect(status).toBeHidden();
  await engine.selectOption("irodori");
  await expect(status).toBeVisible();
  await expect(aivisPath).toBeHidden();
  await expect(status).toContainText(TTS_PHASE_MESSAGES.absent);
  await expect(ethics).toContainText(UI_MESSAGES.ttsEthics);
  await expect(ethics).toContainText(UI_MESSAGES.ttsLicense);
  await expect(consent).not.toBeChecked();
  await expect(start).toBeDisabled();

  const engines = await engine.locator("option").allTextContents();
  await consent.check();
  await expect(start).toBeEnabled();
  await consent.uncheck();
  await expect(start).toBeDisabled();
  const statusAfter = await status.textContent();

  const hints = await Promise.all(
    [UI_MARKS.irodoriBinaryPath, UI_MARKS.irodoriModelPath, UI_MARKS.irodoriVoicePath].map((name) =>
      panel.locator(`label:has(${ui(name)}) small.field-hint`).first().textContent(),
    ),
  );
  const installedShown = await panel.locator(".field-installed:not([hidden])").count();

  expect({ engines, statusAfter, hints, installedShown, problems }).toEqual({
    engines: [UI_MESSAGES.ttsEngineAivis, UI_MESSAGES.ttsEngineIrodori],
    statusAfter: TTS_PHASE_MESSAGES.absent,
    hints: [IRODORI_HINTS.binary, IRODORI_HINTS.model, IRODORI_HINTS.voice],
    installedShown: 0,
    problems: [],
  });
});

const IRODORI_HINTS = {
  binary: "空欄のときは導入済みの実行ファイルを自動で使います（別の実行ファイルを使うときだけ入力）。",
  model: "空欄のときは導入済みのモデルを自動で使います（別のモデルを使うときだけ入力）。",
  voice: "空欄のときはモデルまかせの声で読み上げます（.voice.gguf を作ったときだけ入力）。",
} as const;

const supportedOs = process.platform !== "darwin" || Number.parseInt(release(), 10) >= IRODORI.darwinMinMajor;
const runtimeHere = supportedOs ? IRODORI_PLATFORMS.find((key) => key === `${process.platform}-${process.arch}`) : undefined;

const placeInstalled = async (userData: string): Promise<{ readonly executable: string; readonly modelPath: string } | null> => {
  if (runtimeHere === undefined) return null;
  const runtime = IRODORI_RUNTIMES[runtimeHere];
  const runtimeDir = join(userData, IRODORI.rootDir, IRODORI.runtimeDir);
  const modelDir = join(userData, IRODORI.rootDir, IRODORI.modelDir);
  await mkdir(runtimeDir, { recursive: true });
  await mkdir(modelDir, { recursive: true });
  await Promise.all(runtime.entries.map(({ file }) => writeFile(join(runtimeDir, file), "")));
  const modelPath = join(modelDir, IRODORI_MODEL.file);
  await writeFile(modelPath, "");
  await truncate(modelPath, IRODORI_MODEL.bytes);
  return { executable: join(runtimeDir, runtime.executable), modelPath };
};

test("te-tts-installed: 導入済みの置き場が在ると、設定の実行ファイルとモデルの欄の placeholder と欄の下に、導入済みのパスが出る。保存データの欄は空のまま", async ({
  launchRoom,
  userDataFolder,
}) => {
  const userData = await userDataFolder();
  const installed = await placeInstalled(userData);
  test.skip(installed === null, "Irodori-TTS の取得に対応しない機械");
  await prepareUserData(userData, { models: [] });
  const room = await launchRoom({ userData });
  const { problems } = room;
  await showRoom(room);

  const panel = await openSettingsTab(room, "voice");
  await panel.locator(ui(UI_MARKS.ttsEngineSelect)).selectOption("irodori");
  await expect(panel.locator(ui(UI_MARKS.ttsInstallStatus))).toContainText(TTS_PHASE_MESSAGES.ready);
  const binary = panel.locator(ui(UI_MARKS.irodoriBinaryPath));
  const model = panel.locator(ui(UI_MARKS.irodoriModelPath));
  const installedLines = await panel.locator(".field-installed:not([hidden])").allTextContents();
  const saved = (await room.readStore()).settings.voice.irodori;

  expect({
    placeholders: [await binary.getAttribute("placeholder"), await model.getAttribute("placeholder")],
    values: [await binary.inputValue(), await model.inputValue()],
    installedLines,
    saved: [saved.binaryPath, saved.modelPath],
    problems,
  }).toEqual({
    placeholders: [installed?.executable, installed?.modelPath],
    values: ["", ""],
    installedLines: [`導入済み: ${installed?.executable}`, `導入済み: ${installed?.modelPath}`],
    saved: ["", ""],
    problems: [],
  });
});

const TAB_SIZES = [
  { width: 1280, height: 800 },
  { width: WINDOW.minWidthPx, height: WINDOW.minHeightPx },
] as const;
const CLOSE_BUTTON_PX = 30;

type TabLayout = {
  readonly width: number;
  readonly labels: readonly string[];
  readonly fits: boolean;
  readonly close: { readonly inside: boolean; readonly rightOfTabs: boolean; readonly width: number } | null;
};

test("te-settings-tabs: 幅 1280 と最小の 480×560 で、設定のパネルの見出しに 7 つのタブがスクロールせずに収まる。幅 1280 のペインの設定には閉じるボタンが無く、480×560 では閉じるボタンが縮まずにタブの右のパネルの中に在る。天気のタブでは保存のボタンが無く、音声のタブでは保存とお部屋を閉じるのボタンが見える", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page, problems } = room;
  await showRoom(room);

  const layouts: TabLayout[] = [];
  for (const size of TAB_SIZES) {
    await room.resize(size.width, size.height);
    const panel = await openPanel(room, "settings");
    const frame = await rectOf(page, ui(UI_MARKS.panel));
    const list = await rectOf(page, ui(UI_MARKS.settingsTabs));
    const close = await rectOf(page, ui(UI_MARKS.panelClose));
    const tabRow = panel.locator(ui(UI_MARKS.settingsTabs));
    layouts.push({
      width: size.width,
      labels: await panel.locator('[role="tab"]').allTextContents(),
      fits: await tabRow.evaluate((element) => element.scrollWidth <= element.clientWidth),
      close: close === null || frame === null || list === null ? null : { inside: close.right <= frame.right + 0.5, rightOfTabs: close.left >= list.right - 0.5, width: close.width },
    });
    await closePanel(room);
  }

  const panel = await openPanel(room, "settings");
  const save = panel.locator('button[name="save"]');
  const hide = panel.locator(ui(UI_MARKS.windowHide));
  const onWeather = { save: await save.isVisible(), hide: await hide.isVisible(), place: await panel.locator(ui(UI_MARKS.prefectureSelect)).isVisible() };
  await panel.locator(ui(`${UI_MARKS.settingsTabPrefix}voice`)).click();
  const onVoice = {
    save: await save.isVisible(),
    hide: await hide.isVisible(),
    place: await panel.locator(ui(UI_MARKS.prefectureSelect)).isVisible(),
    voice: await panel.locator('input[name="voice-enabled"]').isVisible(),
  };

  const expected = {
    labels: ["天気", "音声", "表示", "ニュース", "MCP", "Orca", UI_MESSAGES.connectionTab],
    fits: true,
    close: { inside: true, rightOfTabs: true, width: CLOSE_BUTTON_PX },
  };
  expect({ layouts, onWeather, onVoice, problems }).toEqual({
    layouts: TAB_SIZES.map((size) => ({ width: size.width, ...expected, close: size.width >= HUD_LAYOUT.narrowBelowPx ? null : expected.close })),
    onWeather: { save: false, hide: true, place: true },
    onVoice: { save: true, hide: true, place: false, voice: true },
    problems: [],
  });
});

const VOICE_WAIT_MS = 20000;
const MISSING_BINARY = "/nonexistent/character-room-e2e/speech";

test("te-voice-toggle-test: 最上部の読み上げのボタンで読み上げを ON にすると保存され、音声のタブの試し聞きは、書きかけの Irodori-TTS の設定を保存してから鳴らそうとし、鳴らせない旨を出す。OFF にすると試し聞きは押せない", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page, problems } = room;
  await showRoom(room);
  const toggle = page.locator(ui(UI_MARKS.voiceToggle));
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAccessibleName(UI_MESSAGES.voiceToggleOn);
  const enabledAfterToggle = (await room.readStore()).settings.voice.enabled;

  const panel = await openSettingsTab(room, "voice");
  const test = panel.locator(ui(UI_MARKS.ttsTest));
  await expect(panel.locator('input[name="voice-enabled"]')).toBeChecked();
  await panel.locator(ui(UI_MARKS.ttsEngineSelect)).selectOption("irodori");
  await panel.locator(ui(UI_MARKS.irodoriBinaryPath)).fill(MISSING_BINARY);
  await test.click();
  await expect(panel.locator(ui(UI_MARKS.ttsTestStatus))).toHaveText(UI_MESSAGES.ttsTestFailed, { timeout: VOICE_WAIT_MS });
  const saved = (await room.readStore()).settings.voice;

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(panel.locator('input[name="voice-enabled"]')).not.toBeChecked();
  await expect(test).toBeDisabled();

  expect({ enabledAfterToggle, saved: [saved.enabled, saved.engine, saved.irodori.binaryPath], problems }).toEqual({
    enabledAfterToggle: true,
    saved: [true, "irodori", MISSING_BINARY],
    problems: [],
  });
});
