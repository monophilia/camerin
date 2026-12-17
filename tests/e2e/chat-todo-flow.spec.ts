import { readdir } from "node:fs/promises";
import { ORCA_ONLY_UI, TODO_SEND, UI_MARKS, UI_MESSAGES, WINDOW } from "../../src/contract/types";
import type { Json } from "../../src/contract/types";
import { ORCA_FIXTURE } from "./helpers/fake-orca";
import { CHAT_BAR_WIDTH_PX, LINK_WAIT_MS, closePanel, expandItemStack, openPanel, openSettingsTab, openTodoPanel, showRoom, waitForLink } from "./helpers/flow";
import { expect, test, ui } from "./helpers/room";

const TODO_TITLE = "牛乳を買う";
const DRAFT_TITLE = "下書き";
const CHAT_TEXT = "こんにちは";
const SCHEDULE_TITLE = "朝のスタンドアップ";
const NEWS_TITLE = "古い形式のニュース";
const FLOW_TIMEOUT_MS = 120000;
const RESYNC_WAIT_MS = 10000;
const BOT_LIST_ARGV = "bot list --json";

test("te-orca-hidden: CLI が無く MCP も未接続の時、チャット欄・item スタック・Orca のメニュー項目・Todo の送信ボタンは DOM に無く、Todo のボタンと Todo の登録は使える", async ({
  launchRoom,
}) => {
  const room = await launchRoom();
  const { page, problems } = room;
  await showRoom(room);

  const panel = await openTodoPanel(room);
  await panel.locator('input[name="title"]').fill(TODO_TITLE);
  await panel.locator('button[name="add"]').click();
  await expect(panel.locator(".todo-row")).toHaveCount(1);
  await expect.poll(async () => (await room.readStore()).todos.map((todo) => todo.title)).toEqual([TODO_TITLE]);

  const orcaUi = (await Promise.all(ORCA_ONLY_UI.map((mark) => page.locator(ui(mark)).count()))).reduce((sum, count) => sum + count, 0);
  const todoButton = await page.locator(ui(UI_MARKS.todoButton)).count();
  const added = (await room.readStore()).todos.map((todo) => todo.title);

  expect({ orcaUi, todoButton, added, problems }).toEqual({ orcaUi: 0, todoButton: 1, added: [TODO_TITLE], problems: [] });
});

test("te-cli-link: 偽の CLI が在ると、MCP を呼ばなくても接続になり、item スタックに CLI の item、チャットのパネルにホームを先頭にした一覧と履歴が出る", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: true } });
  const { page, problems } = room;
  await showRoom(room);

  await waitForLink(room);
  await expect(page.locator(`${ui("item-stack")} .card-title`)).toHaveCount(2);
  const stack = await page.locator(`${ui("item-stack")} .card-title`).allTextContents();

  const panel = await openPanel(room, "chat");
  const titles = await panel.locator(".chat-select .chat-title").allTextContents();
  const homeMarks = await panel.locator(".chat-select").evaluateAll((rows) => rows.map((row) => row.querySelector(".chat-home")?.textContent ?? ""));
  await expect(panel.locator(".chat-message-text")).toHaveText([ORCA_FIXTURE.earlierUser, ORCA_FIXTURE.earlierBot], { timeout: LINK_WAIT_MS });

  const listCalls = async (): Promise<number> => (await room.orca.calls()).filter(({ argv }) => argv.join(" ") === BOT_LIST_ARGV).length;
  const callsBefore = await listCalls();
  await closePanel(room);
  const settings = await openSettingsTab(room, "orca");
  await settings.locator('input[name="orca-bot-name"]').fill(ORCA_FIXTURE.bot);
  await settings.locator('button[name="save"]').click();
  await expect.poll(async () => (await listCalls()) > callsBefore, { timeout: RESYNC_WAIT_MS }).toBe(true);
  const savedBot = (await room.readStore()).settings.orca.botName;

  expect({ stack, titles, homeMarks, savedBot, problems }).toEqual({
    stack: [ORCA_FIXTURE.itemTitle, ORCA_FIXTURE.plainItemTitle],
    titles: [ORCA_FIXTURE.homeTitle, ORCA_FIXTURE.otherTitle, ORCA_FIXTURE.itemTitle],
    homeMarks: [UI_MESSAGES.chatHome, "", ""],
    savedBot: ORCA_FIXTURE.bot,
    problems: [],
  });
});

test("te-chat-send: チャット欄に入れて Enter を押すと、偽の CLI がホームチャットへの送信を記録し、入力が空になり、チャットのパネルの履歴に送った本文と返事が出る", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: false } });
  const { page, problems } = room;
  await showRoom(room);
  await room.resize(CHAT_BAR_WIDTH_PX, WINDOW.heightPx);
  await waitForLink(room);

  const input = page.locator(ui(UI_MARKS.chatInput));
  await expect(input).toBeEnabled({ timeout: LINK_WAIT_MS });
  await expect(page.locator(ui(UI_MARKS.chatTarget))).toHaveText(ORCA_FIXTURE.homeTitle);
  await input.fill(CHAT_TEXT);
  await input.press("Enter");

  await expect.poll(() => room.orca.sent(), { timeout: LINK_WAIT_MS }).toHaveLength(1);
  const sent = await room.orca.sent();
  await expect(input).toHaveValue("");

  await page.locator(ui(UI_MARKS.chatTarget)).click();
  const history = page.locator(`${ui(UI_MARKS.panel)} .chat-message-text`);
  await expect(history).toHaveText([ORCA_FIXTURE.earlierUser, ORCA_FIXTURE.earlierBot, CHAT_TEXT, ORCA_FIXTURE.reply], { timeout: LINK_WAIT_MS });

  expect({ sent, history: await history.allTextContents(), problems }).toEqual({
    sent: [{ chatId: ORCA_FIXTURE.homeChat, text: CHAT_TEXT }],
    history: [ORCA_FIXTURE.earlierUser, ORCA_FIXTURE.earlierBot, CHAT_TEXT, ORCA_FIXTURE.reply],
    problems: [],
  });
});

test("te-todo-flow: Todo を登録し、完了にし、ホームチャットへ送ると、偽の CLI が「Todo: 牛乳を買う」を記録し、行に「送信済み」が出る。アプリを起動し直しても Todo が残る", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: false } });
  const { page } = room;
  await showRoom(room);
  await room.resize(CHAT_BAR_WIDTH_PX, WINDOW.heightPx);
  await waitForLink(room);
  await expect(page.locator(ui(UI_MARKS.chatInput))).toBeEnabled({ timeout: LINK_WAIT_MS });
  await room.resize(WINDOW.widthPx, WINDOW.heightPx);

  const panel = await openTodoPanel(room);
  const title = panel.locator('input[name="title"]');
  const memo = panel.locator('textarea[name="memo"]');
  const add = panel.locator('button[name="add"]');
  await expect(add).toBeDisabled();
  await title.fill(TODO_TITLE);
  await add.click();
  const row = panel.locator(".todo-row", { hasText: TODO_TITLE });
  await expect(row).toHaveCount(1);
  const formAfterAdd = { title: await title.inputValue(), memo: await memo.inputValue(), addDisabled: await add.isDisabled() };

  await title.fill(DRAFT_TITLE);
  await row.locator('input[name="done"]').check();
  await expect.poll(async () => (await room.readStore()).todos.map((todo) => todo.done)).toEqual([true]);
  await expect(title).toHaveValue(DRAFT_TITLE);
  await title.fill("");

  await row.locator(ui("todo-send")).click();
  await expect.poll(() => room.orca.sent(), { timeout: LINK_WAIT_MS }).toHaveLength(1);
  const sentText = (await room.orca.sent()).at(-1)?.text;
  const label = await row.locator(".todo-sent").textContent();
  await expect.poll(async () => (await room.readStore()).todos.map((todo) => todo.sentAt !== null)).toEqual([true]);

  await room.close();
  const restarted = await launchRoom({ userData: room.userData });
  await showRoom(restarted);
  const reopened = await openTodoPanel(restarted);
  const afterRestart = await reopened.locator(".todo-row .todo-title").allTextContents();

  expect({ sent: sentText, label, afterRestart, formAfterAdd, problems: [...room.problems, ...restarted.problems] }).toEqual({
    sent: `${TODO_SEND.prefix}${TODO_TITLE}`,
    label: UI_MESSAGES.todoSent,
    afterRestart: [TODO_TITLE],
    formAfterAdd: { title: "", memo: "", addDisabled: true },
    problems: [],
  });
});

test("te-question-answer: CLI の item の質問カードで「案 A」を選んで回答すると、偽の CLI が item のチャットへの回答の本文を記録し、カードが回答済みになる", async ({
  launchRoom,
}) => {
  test.setTimeout(FLOW_TIMEOUT_MS);
  const room = await launchRoom({ orca: { question: true } });
  const { page, problems } = room;
  await showRoom(room);

  const card = page.locator(ui("question-card"));
  await expandItemStack(room);
  await expect(card).toBeVisible({ timeout: LINK_WAIT_MS });
  await expect(card).toContainText(ORCA_FIXTURE.question);
  await card.locator('input[name="option"][value="0"]').check();
  await card.locator('button[name="answer"]').click();

  await expect.poll(() => room.orca.sent(), { timeout: LINK_WAIT_MS }).toHaveLength(1);
  const sent = (await room.orca.sent()).at(-1);
  await expect(card.locator('[data-answered="true"]')).toHaveCount(1);
  const answered = await card.locator(".question-answered").textContent();

  expect({ sent, answered, problems }).toEqual({
    sent: { chatId: ORCA_FIXTURE.itemChat, text: `item #${ORCA_FIXTURE.itemNumber} への回答です。\n「${ORCA_FIXTURE.question}」→ ${ORCA_FIXTURE.labels[0]}` },
    answered: "回答済み",
    problems: [],
  });
});

const LEGACY_STORE: Json = {
  version: 1,
  schedule: [{ id: "legacy-schedule", date: "2026-12-15", time: "09:30", title: SCHEDULE_TITLE, category: "会議", done: false }],
  news: [
    { id: "legacy-news", source: "injected", title: NEWS_TITLE, summary: null, url: null, tag: "メモ", publishedAt: "2026-12-14T09:00:00.000Z", reactionText: null },
  ],
  requests: [{ id: "legacy-request", title: "古い依頼", body: "返信を待つ", status: "open" }],
  settings: {
    voice: { enabled: false, volume: 0.8, engine: "aivis", enginePath: "", speakerStyleId: null },
    weather: { latitude: 35.68, longitude: 139.76, cityLabel: "東京" },
    news: { feedUrls: [] },
    mcp: { enabled: false, port: 47821 },
    orca: { appPath: "/Applications/Orca.app" },
  },
  orca: {
    items: [],
    tasks: [],
    notices: [],
    questions: [],
    chats: [],
    messages: [],
    outbox: [{ id: "legacy-outbox", kind: "request", state: "queued", createdAt: "2026-12-14T09:00:00.000Z", requestId: "legacy-request", text: "古い依頼" }],
  },
};

test("te-legacy-store: requests の鍵と回収キューの request を持ち、todos の鍵が無い store.json で起動しても、破損として退避されず、予定とニュースが残る", async ({
  launchRoom,
}) => {
  const room = await launchRoom({ rawStore: LEGACY_STORE });
  const { problems } = room;
  await showRoom(room);

  const schedule = await openPanel(room, "schedule");
  const scheduleTitles = await schedule.locator(".schedule-title").allTextContents();
  await closePanel(room);
  const news = await openPanel(room, "news");
  const newsTitles = await news.locator(".news-title").allTextContents();
  const corruptFiles = (await readdir(room.userData)).filter((name) => name.includes("corrupt"));

  expect({ corruptFiles, schedule: scheduleTitles, news: newsTitles, problems }).toEqual({
    corruptFiles: [],
    schedule: [SCHEDULE_TITLE],
    news: [NEWS_TITLE],
    problems: [],
  });
});
