import { mkdir, truncate, writeFile } from "node:fs/promises";
import { release } from "node:os";
import { join } from "node:path";
import { IRODORI, IRODORI_MODEL, IRODORI_PLATFORMS, IRODORI_RUNTIMES, POSTAL, TTS_PHASE_MESSAGES, UI_MARKS, UI_MESSAGES } from "../../src/contract/types";
import type { Json } from "../../src/contract/types";
import { openPanel, showRoom } from "./helpers/flow";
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

test("te-tts-settings: 設定の音声の欄に、エンジンのプルダウン・Irodori-TTS の状態（未導入）・利用の条件・同意のチェックが見え、同意するまで取得のボタンを押せない（取得は始めない）", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { problems } = room;
  await showRoom(room);

  const panel = await openPanel(room, "settings");
  const engine = panel.locator(ui(UI_MARKS.ttsEngineSelect));
  const status = panel.locator(ui(UI_MARKS.ttsInstallStatus));
  const ethics = panel.locator(ui(UI_MARKS.ttsEthics));
  const consent = panel.locator(ui(UI_MARKS.ttsConsent));
  const start = panel.locator(ui(UI_MARKS.ttsInstallStart));

  await expect(engine).toBeVisible();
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

  const panel = await openPanel(room, "settings");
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
