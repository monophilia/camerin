import { LAUNCHER_ITEMS, MCP, ORCA_ONLY_UI, UI_MARKS } from "../../src/contract/types";
import type { McpToolInputs, OrcaItem } from "../../src/contract/types";
import { closePanel, openPanel, showRoom, waitForLink } from "./helpers/flow";
import { captureLayouts } from "./helpers/layout-shots";
import { SEED_SETTINGS, expect, freePort, test, ui } from "./helpers/room";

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

test("te-orca-flow: 未接続では Orca の UI が 0 件で、設定から MCP を有効にして接続すると Orca の項目と質問カードが出て、回答できる", async ({
  launchRoom,
  connectBot,
}) => {
  const room = await launchRoom();
  const { page, openManually, windowVisible, readToken, problems } = room;
  const handle = page.locator(ui(UI_MARKS.launcherHandle));
  const panel = page.locator(ui(UI_MARKS.panel));
  const stack = page.locator(ui("item-stack"));
  const questionCard = page.locator(ui("question-card"));
  const orcaUiCount = async (): Promise<number> =>
    (await Promise.all(ORCA_ONLY_UI.map((mark) => page.locator(ui(mark)).count()))).reduce((sum, count) => sum + count, 0);
  const port = await freePort();

  await openManually();
  await expect.poll(windowVisible).toBe(true);
  await expect(handle).toBeVisible();
  expect(await orcaUiCount()).toBe(0);

  await handle.click();
  await page.locator(ui(`${UI_MARKS.launcherItemPrefix}settings`)).click();
  await expect(panel).toHaveAccessibleName(LAUNCHER_ITEMS.settings.title);
  await panel.locator('input[name="mcp-enabled"]').check();
  await panel.locator('input[name="mcp-port"]').fill(String(port));
  await panel.locator('button[name="save"]').click();
  await expect
    .poll(() => fetch(`http://${MCP.host}:${port}${MCP.path}`).then((response) => response.status, () => 0), { timeout: READY_WAIT_MS })
    .toBe(401);
  await page.locator(ui(UI_MARKS.panelClose)).click();
  await expect(panel).toHaveCount(0);
  const before = await orcaUiCount();

  const bot = await connectBot(port, await readToken());
  await handle.click();
  for (const mark of ORCA_LAUNCHERS) await expect(page.locator(ui(mark))).toBeVisible();
  const launchersShown = (await Promise.all(ORCA_LAUNCHERS.map((mark) => page.locator(ui(mark)).isVisible()))).every(Boolean);
  await handle.click();
  await expect(handle).toHaveAttribute("aria-expanded", "false");

  await bot.call("sync_items", { items: [ITEM] });
  await bot.call("ask_question", QUESTION);
  await expect(stack).toBeVisible();
  await expect(questionCard).toContainText(QUESTION.text);
  const cardShown = (await stack.isVisible()) && ((await questionCard.textContent()) ?? "").includes(QUESTION.text);

  await captureLayouts(room, "orca", true);

  await questionCard.locator('input[name="option"][value="0"]').check();
  await questionCard.locator('button[name="answer"]').click();

  await expect
    .poll(async () => (await bot.call("pull_outbox", { limit: MCP.pullOutboxMax })).entries.length, { timeout: READY_WAIT_MS })
    .toBe(1);
  const pulled = await bot.call("pull_outbox", { limit: MCP.pullOutboxMax });
  const pulledAnswers = pulled.entries.map((entry) => (entry.kind === "answer" ? [entry.kind, entry.questionId, entry.selected] : [entry.kind]));
  expect(pulledAnswers).toEqual([["answer", "q1", [0]]]);

  expect(await bot.call("ack_outbox", { ids: pulled.entries.map((entry) => entry.id) })).toEqual({ acked: 1 });
  await expect(questionCard).toHaveCount(0);
  const remaining = (await bot.call("pull_outbox", { limit: MCP.pullOutboxMax })).entries;
  expect(remaining).toEqual([]);

  expect({ before, afterConnect: launchersShown && cardShown, answered: pulledAnswers.length === 1 && remaining.length === 0, problems }).toEqual({
    before: 0,
    afterConnect: true,
    answered: true,
    problems: [],
  });
});

const MCP_LINE = "MCP から";
const MCP_NOTICE = "MCP の通知";
const MCP_NEWS = "MCP のニュース";
const SPEECH_WAIT_MS = 30000;

test("te-mcp-coexist: CLI の連携中も、MCP の speak・notify・add_news は成功し、吹き出し・通知・ニュースに出る", async ({ launchRoom, connectBot }) => {
  test.setTimeout(120000);
  const port = await freePort();
  const room = await launchRoom({ orca: { question: false }, store: { settings: { ...SEED_SETTINGS, mcp: { enabled: true, port } } } });
  const { page, readToken, problems } = room;
  const bubble = page.locator(ui(UI_MARKS.bubble));

  await showRoom(room);
  await waitForLink(room);
  await expect
    .poll(() => fetch(`http://${MCP.host}:${port}${MCP.path}`).then((response) => response.status, () => 0), { timeout: READY_WAIT_MS })
    .toBe(401);

  const bot = await connectBot(port, await readToken());
  const spoken = await bot.call("speak", { text: MCP_LINE, expression: "happy" });
  await expect(bubble).toHaveText(MCP_LINE, { timeout: SPEECH_WAIT_MS });
  const bubbleText = await bubble.textContent();
  const notified = await bot.call("notify", { kind: "info", title: MCP_NOTICE, body: null, itemNumber: null, speak: false });
  const added = await bot.call("add_news", { title: MCP_NEWS, summary: null, url: null, tag: "MCP", reactionText: null });

  const notices = await openPanel(room, "notices");
  await expect(notices.locator(".notice-title")).toHaveText([MCP_NOTICE]);
  const noticeCount = await notices.locator(".notice-row").count();
  await closePanel(room);
  const news = await openPanel(room, "news");
  await expect(news.locator(".news-title")).toHaveText([MCP_NEWS]);
  const newsCount = await news.locator(".news-title").count();

  expect({
    bubble: bubbleText,
    notices: noticeCount,
    news: newsCount,
    accepted: [spoken.outcome.length > 0, notified.id.length > 0, added.id.length > 0],
    problems,
  }).toEqual({ bubble: MCP_LINE, notices: 1, news: 1, accepted: [true, true, true], problems: [] });
});
