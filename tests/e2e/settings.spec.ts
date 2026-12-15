import { POSTAL, TTS_PHASE_MESSAGES, UI_MARKS, UI_MESSAGES } from "../../src/contract/types";
import type { Json } from "../../src/contract/types";
import { openPanel, showRoom } from "./helpers/flow";
import { STUB_FORECAST, expect, test, ui } from "./helpers/room";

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

  expect({ engines, statusAfter, problems }).toEqual({
    engines: [UI_MESSAGES.ttsEngineAivis, UI_MESSAGES.ttsEngineIrodori],
    statusAfter: TTS_PHASE_MESSAGES.absent,
    problems: [],
  });
});
