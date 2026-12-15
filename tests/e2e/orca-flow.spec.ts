import { LAUNCHER_ITEMS, MCP, ORCA_ONLY_UI, UI_MARKS } from "../../src/contract/types";
import type { OrcaItem, McpToolInputs } from "../../src/contract/types";
import { expect, freePort, test, ui } from "./helpers/room";

const ITEM: OrcaItem = {
  number: 7,
  title: "ロゴの案を決める",
  description: "候補の中から 1 案を選ぶ",
  doneMeans: "案が 1 つに決まっている",
  status: "needs-you",
  chatId: null,
  updatedAt: "2026-12-15T09:00:00+09:00",
};

const QUESTION: McpToolInputs["ask_question"] = {
  id: "q1",
  itemNumber: ITEM.number,
  text: "どちらの案にしますか？",
  options: [
    { label: "案 A", detail: null },
    { label: "案 B", detail: "落ち着いた配色" },
  ],
  recommended: 0,
  multi: false,
  allowFreeText: false,
};

const ORCA_LAUNCHERS = ORCA_ONLY_UI.filter((mark) => mark.startsWith(UI_MARKS.launcherItemPrefix));
const READY_WAIT_MS = 15000;

test("te-orca-flow: MCP を有効にすると接続した bot の item と質問がスタックに出て、カードで回答すると bot が回収して受領できる", async ({ launchRoom, connectBot }) => {
  const { page, openManually, windowVisible, readToken, problems } = await launchRoom();
  const panel = page.locator(ui(UI_MARKS.panel));
  const stack = page.locator(ui("item-stack"));
  const questionCard = page.locator(ui("question-card"));
  const port = await freePort();

  await openManually();
  await expect.poll(windowVisible).toBe(true);
  await expect(page.locator(ui(UI_MARKS.launcherHandle))).toBeVisible();
  for (const mark of ORCA_ONLY_UI) await expect(page.locator(ui(mark))).toHaveCount(0);

  await page.locator(ui(UI_MARKS.launcherHandle)).click();
  await page.locator(ui(`${UI_MARKS.launcherItemPrefix}settings`)).click();
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS.settings.title);
  await panel.locator('input[name="mcp-enabled"]').check();
  await panel.locator('input[name="mcp-port"]').fill(String(port));
  await panel.locator('button[name="save"]').click();
  await expect
    .poll(() => fetch(`http://${MCP.host}:${port}${MCP.path}`).then((response) => response.status, () => 0), { timeout: READY_WAIT_MS })
    .toBe(401);
  await page.locator(ui(UI_MARKS.panelClose)).click();
  for (const mark of ORCA_ONLY_UI) await expect(page.locator(ui(mark))).toHaveCount(0);

  const bot = await connectBot(port, await readToken());
  for (const mark of ORCA_LAUNCHERS) await expect(page.locator(ui(mark))).toBeVisible();

  await bot.call("sync_items", { items: [ITEM] });
  await bot.call("ask_question", QUESTION);
  await expect(stack).toBeVisible();
  await expect(questionCard).toContainText(QUESTION.text);

  await questionCard.locator('input[name="option"][value="0"]').check();
  await questionCard.locator('button[name="answer"]').click();

  await expect
    .poll(async () => (await bot.call("pull_outbox", { limit: MCP.pullOutboxMax })).entries.length, { timeout: READY_WAIT_MS })
    .toBe(1);
  const pulled = await bot.call("pull_outbox", { limit: MCP.pullOutboxMax });
  expect(pulled.entries.map((e) => (e.kind === "answer" ? [e.kind, e.questionId, e.selected] : [e.kind]))).toEqual([["answer", "q1", [0]]]);

  expect(await bot.call("ack_outbox", { ids: pulled.entries.map((e) => e.id) })).toEqual({ acked: 1 });
  await expect(questionCard).toHaveCount(0);
  expect((await bot.call("pull_outbox", { limit: MCP.pullOutboxMax })).entries).toEqual([]);

  expect(problems).toEqual([]);
});
