import { describe, expect, it, vi } from "vitest";
import { EMPTY_ORCA, EMPTY_STORE, FIELD_CHAR_LIMITS, ORCA_ONLY_UI, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../../src/contract/types";
import type {
  ChatMessage,
  ItemStatus,
  NoticeKind,
  OrcaChat,
  OrcaData,
  OrcaItem,
  OrcaLinkState,
  OrcaNotice,
  OrcaQuestion,
  OrcaTask,
  OutboxEntry,
  OutboxState,
  PanelId,
  PanelLayout,
  SettingsTabId,
  StoreMutation,
  TaskState,
} from "../../../src/contract/types";
import { CHAT_SENDING_ATTRIBUTE } from "../../../src/renderer/hud/chat-send";
import { createItemStack } from "../../../src/renderer/hud/item-stack";
import { renderChatOffline, renderOrcaPanel } from "../../../src/renderer/hud/panels-orca";
import type { OrcaPanelActions, OrcaPanelView } from "../../../src/renderer/hud/panels-orca";

const AT = "2026-12-15T09:00:00.000Z";

const orcaMark = (mark: (typeof ORCA_ONLY_UI)[number]): string => mark;
const CHAT_VIEW = orcaMark("chat-view");
const OPEN_BUTTON = orcaMark("orca-open-button");
const ITEM_STACK = orcaMark("item-stack");
const QUESTION_CARD = orcaMark("question-card");

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const task = (id: string, title: string, state: TaskState): OrcaTask => ({
  id,
  title,
  state,
  itemNumber: null,
  agent: null,
  updatedAt: AT,
});

const notice = (id: string, title: string, read: boolean, kind: NoticeKind = "info"): OrcaNotice => ({
  id,
  kind,
  title,
  body: null,
  itemNumber: null,
  createdAt: AT,
  read,
});

const chat = (id: string, title: string, isHome: boolean, summary: string | null = null): OrcaChat => ({
  id,
  title,
  state: "active",
  isHome,
  summary,
  lastActivityAt: AT,
});

const message = (id: string, chatId: string, role: ChatMessage["role"], text: string, at = AT): ChatMessage => ({
  id,
  chatId,
  role,
  text,
  at,
});

const messageEntry = (messageId: string, chatId: string, state: OutboxState): OutboxEntry => ({
  id: `outbox-${messageId}`,
  kind: "message",
  state,
  createdAt: AT,
  chatId,
  messageId,
  text: "",
});

const item = (number: number, title: string, status: ItemStatus): OrcaItem => ({
  number,
  title,
  description: "",
  doneMeans: "",
  status,
  chatId: null,
  updatedAt: AT,
});

const question = (patch: Partial<OrcaQuestion> & Pick<OrcaQuestion, "id">): OrcaQuestion => ({
  itemNumber: null,
  text: "どれにしますか",
  options: [
    { label: "案A", detail: null },
    { label: "案B", detail: null },
  ],
  recommended: null,
  multi: false,
  allowFreeText: false,
  askedAt: AT,
  answered: false,
  ...patch,
});

const fill = (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null, value: string): void => {
  if (element === null) return;
  element.value = value;
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
};

const control = <T extends HTMLElement = HTMLInputElement>(scope: ParentNode, name: string): T | null =>
  scope.querySelector<T>(`[name="${name}"]`);

const textsOf = (scope: ParentNode, selector: string): readonly (string | null)[] =>
  Array.from(scope.querySelectorAll(selector), (element) => element.textContent);

type MountOptions = {
  readonly selectedChatId?: string | null;
  readonly layout?: PanelLayout;
  readonly chatDetailOpen?: boolean;
  readonly selectedNoticeId?: string | null;
  readonly noticeDetailOpen?: boolean;
  readonly sendResult?: boolean;
  readonly canOpenOrca?: boolean;
  readonly sendingChatIds?: ReadonlySet<string>;
};

const mountPanel = (panel: PanelId, orca: Partial<OrcaData> = {}, options: MountOptions = {}) => {
  const mutations: StoreMutation[] = [];
  const sent: (readonly [string, string])[] = [];
  const closedChat: boolean[] = [];
  const opened: SettingsTabId[] = [];
  const openOrca = vi.fn<() => void>();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  const state: { view: OrcaPanelView } = {
    view: {
      store: { ...EMPTY_STORE, orca: { ...EMPTY_ORCA, ...orca } },
      selectedChatId: options.selectedChatId ?? null,
      layout: options.layout ?? "sheet",
      chatDetailOpen: options.chatDetailOpen ?? false,
      selectedNoticeId: options.selectedNoticeId ?? null,
      noticeDetailOpen: options.noticeDetailOpen ?? false,
      canOpenOrca: options.canOpenOrca ?? true,
      sendingChatIds: options.sendingChatIds ?? new Set(),
    },
  };
  const draw = (): void => {
    host.replaceChildren(...renderOrcaPanel(panel, state.view, actions));
  };
  const actions: OrcaPanelActions = {
    mutate: (mutation) => {
      mutations.push(mutation);
    },
    openOrca,
    selectChat: (chatId) => {
      state.view = { ...state.view, selectedChatId: chatId };
      draw();
    },
    sendChat: (chatId, text) => {
      sent.push([chatId, text]);
      return Promise.resolve(options.sendResult ?? true);
    },
    selectNotice: (id) => {
      state.view = { ...state.view, selectedNoticeId: id, noticeDetailOpen: id !== null };
      draw();
    },
    closeDetail: () => {
      state.view = { ...state.view, noticeDetailOpen: false };
      draw();
    },
    closeChatDetail: () => {
      closedChat.push(true);
      state.view = { ...state.view, chatDetailOpen: false };
      draw();
    },
    openSettings: (tab) => {
      opened.push(tab);
    },
  };
  draw();
  return { host, mutations, openOrca, sent, closedChat, opened };
};

const mountStack = (orca: Partial<OrcaData> = {}, link: OrcaLinkState = "connected", canOpenOrca = true) => {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const answers: (readonly [string, readonly number[], string | null])[] = [];
  const openOrca = vi.fn<() => void>();
  const stack = createItemStack(root, {
    answer: (questionId, selected, freeText) => {
      answers.push([questionId, selected, freeText]);
      return Promise.resolve(true);
    },
    openOrca,
    canOpenOrca,
  });
  const render = (next: Partial<OrcaData>, state: OrcaLinkState = "connected"): void => {
    stack.render({ ...EMPTY_ORCA, ...next }, state);
  };
  render(orca, link);
  return { root, answers, openOrca, render };
};

const orcaMarksIn = (scope: ParentNode): readonly string[] =>
  ORCA_ONLY_UI.filter((mark) => scope.querySelector(selectorOf(mark)) !== null);

const optionsOf = (scope: ParentNode, questionId: string): readonly HTMLInputElement[] =>
  Array.from(scope.querySelectorAll<HTMLInputElement>(`[data-question-id="${questionId}"] [name="option"]`));

const answerButtonOf = (scope: ParentNode, questionId: string): HTMLElement | null =>
  scope.querySelector<HTMLElement>(`[data-question-id="${questionId}"] [name="answer"]`);

describe("タスクのパネル", () => {
  it("題と状態が出る", () => {
    const { host } = mountPanel("tasks", { tasks: [task("t1", "ビルド", "running"), task("t2", "テスト", "failed")] });
    const rows = Array.from(host.querySelectorAll(".task-row"), (row) => [
      row.querySelector(".task-title")?.textContent,
      row.getAttribute("data-state"),
    ]);
    expect(rows).toEqual([
      ["ビルド", "running"],
      ["テスト", "failed"],
    ]);
  });

  it("題に含まれる HTML の文字列は、要素にならず文字として出る", () => {
    const { host } = mountPanel("tasks", { tasks: [task("t1", "<img src=x onerror=1>", "running")] });
    expect([host.querySelectorAll("img").length, textsOf(host, ".task-title")]).toEqual([0, ["<img src=x onerror=1>"]]);
  });
});

describe("通知のパネル", () => {
  it("未読の通知があっても、描くだけでは変更を渡さない", () => {
    const { mutations } = mountPanel("notices", { notices: [notice("n1", "完了しました", false), notice("n2", "既読", true)] });
    expect(mutations).toEqual([]);
  });

  it("通知の題と、未読の印が出る", () => {
    const { host } = mountPanel("notices", { notices: [notice("n1", "完了しました", false), notice("n2", "既読", true)] });
    const rows = Array.from(host.querySelectorAll(".notice-row"), (row) => [
      row.querySelector(".notice-title")?.textContent,
      row.getAttribute("data-read"),
    ]);
    expect(rows).toContainEqual(["完了しました", "false"]);
    expect(rows).toContainEqual(["既読", "true"]);
  });
});

describe("チャットのパネル", () => {
  const chats = [chat("c2", "調査", false, "調べています"), chat("c1", "Home", true)];
  const messages = [
    message("m1", "c1", "bot", "おはよう"),
    message("m2", "c2", "bot", "こんにちは"),
    message("m3", "c2", "user", "よろしく"),
  ];
  const listOf = (host: ParentNode): readonly string[] =>
    Array.from(host.querySelectorAll('[name="chat-select"]'), (row) =>
      [row.querySelector(".chat-title")?.textContent, row.querySelector(".chat-home")?.textContent].filter((text) => text !== undefined).join(" "),
    );

  it("th-chat-panel: ホームを先頭にした一覧と選んだチャットの履歴を出し、入力欄と依頼のフォームを持たない。at が空のメッセージは時刻を出さない", () => {
    const { host } = mountPanel("chat", {
      chats: [chat("c2", "c2", false), chat("c1", "Home", true)],
      messages: [message("m1", "c1", "bot", "おはよう", ""), message("m2", "c2", "user", "よろしく", "")],
    });
    expect({
      list: listOf(host),
      inputs: host.querySelectorAll("input, textarea, select, form").length,
      times: host.querySelectorAll("time").length,
    }).toEqual({ list: ["Home ホーム", "c2"], inputs: 0, times: 0 });
    expect(textsOf(host, `${selectorOf(CHAT_VIEW)} .chat-message-text`)).toEqual(["おはよう"]);
  });

  it("th-chat-panel: ホームの印は UI_MESSAGES.chatHome で、ホーム以外には付かない", () => {
    const { host } = mountPanel("chat", { chats, messages });
    expect(textsOf(host, ".chat-home")).toEqual([UI_MESSAGES.chatHome]);
  });

  it("th-chat-panel: 一覧は Home が先頭で、選んだチャットのメッセージだけが履歴に出る。選ぶと selectChat が呼ばれて履歴が替わる", () => {
    const { host, mutations } = mountPanel("chat", { chats, messages });
    const homeTexts = textsOf(host, `${selectorOf(CHAT_VIEW)} .chat-message-text`);
    host.querySelector<HTMLElement>('[name="chat-select"][data-chat-id="c2"]')?.click();
    const shownTexts = textsOf(host, `${selectorOf(CHAT_VIEW)} .chat-message-text`);
    expect([listOf(host)[0], homeTexts, shownTexts, mutations]).toEqual(["Home ホーム", ["おはよう"], ["こんにちは", "よろしく"], []]);
  });

  it("th-chat-panel: 選んだチャットが一覧に無い時は先頭（ホーム）の履歴を出す", () => {
    const { host } = mountPanel("chat", { chats, messages }, { selectedChatId: "gone" });
    expect(textsOf(host, `${selectorOf(CHAT_VIEW)} .chat-message-text`)).toEqual(["おはよう"]);
  });

  it("チャットの一覧に、題・状態・最新の要約が出る", () => {
    const { host } = mountPanel("chat", { chats, messages });
    const rows = Array.from(host.querySelectorAll('[name="chat-select"]'), (row) => [
      row.querySelector(".chat-title")?.textContent,
      row.getAttribute("data-state"),
      row.querySelector(".chat-summary")?.textContent ?? null,
    ]);
    expect(rows).toEqual([
      ["Home", "active", null],
      ["調査", "active", "調べています"],
    ]);
  });

  it("送ったメッセージに、回収キューの状態（送信待ち・回収済み・受領済み）が出る", () => {
    const sent = [message("u1", "c1", "user", "一つ目"), message("u2", "c1", "user", "二つ目"), message("u3", "c1", "user", "三つ目")];
    const { host } = mountPanel("chat", {
      chats,
      messages: [...sent, message("b1", "c1", "bot", "返事")],
      outbox: [messageEntry("u1", "c1", "queued"), messageEntry("u2", "c1", "pulled"), messageEntry("u3", "c1", "acked")],
    });
    const stateLabels = textsOf(host, `${selectorOf(CHAT_VIEW)} .outbox-state`);
    expect(stateLabels).toEqual([UI_MESSAGES.outboxQueued, UI_MESSAGES.outboxPulled, UI_MESSAGES.outboxAcked]);
  });

  it("th-chat-panel: at が在るメッセージは、その時刻を time 要素に出す", () => {
    const { host } = mountPanel("chat", { chats, messages: [message("m1", "c1", "bot", "おはよう", AT), message("m2", "c1", "bot", "続き", "")] });
    const times = Array.from(host.querySelectorAll("time"), (element) => element.getAttribute("datetime"));
    expect(times).toEqual([AT]);
  });

  it("th-chat-panel: 履歴が 0 件のチャットは UI_MESSAGES.chatEmpty を出し、チャットが 1 つも無い時はチャットの履歴の表示を出さない", () => {
    const withChat = mountPanel("chat", { chats: [chat("c1", "Home", true)], messages: [] });
    const emptyHistory = textsOf(withChat.host, `${selectorOf(CHAT_VIEW)} .panel-empty`);
    const noChat = mountPanel("chat");
    expect([emptyHistory, noChat.host.querySelector(selectorOf(CHAT_VIEW)), noChat.host.querySelectorAll('[name="chat-select"]').length]).toEqual([
      [UI_MESSAGES.chatEmpty],
      null,
      0,
    ]);
  });

  it("メッセージと題に含まれる HTML の文字列は、要素にならず文字として出る", () => {
    const { host } = mountPanel("chat", {
      chats: [chat("c1", "<b>題</b>", true)],
      messages: [message("m1", "c1", "bot", "<img src=x onerror=1>")],
    });
    expect([host.querySelectorAll("img, b").length, textsOf(host, ".chat-message-text")]).toEqual([0, ["<img src=x onerror=1>"]]);
  });
});

describe("2 ペインのチャットと通知", () => {
  const ui = (host: ParentNode, mark: string): HTMLElement | null => host.querySelector<HTMLElement>(selectorOf(mark));
  const chats = [chat("c1", "調査", false), chat("home", "Home", true)];
  const messages = [message("m1", "home", "bot", "おはよう"), message("m2", "c1", "bot", "こんにちは")];
  const paneInput = (host: ParentNode): HTMLInputElement | null => ui(host, UI_MARKS.chatPaneInput) as HTMLInputElement | null;
  const pressEnter = (input: HTMLInputElement | null): void => {
    input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  };

  it("th-split-chat: 幅が広いと split-list にチャットの一覧（ホームが先頭）、split-detail に選んだチャットの履歴と送信のフォームが出て、Enter で選んだチャットへ前後の空白を除いた本文を 1 回送り、成功で入力が空になる", async () => {
    const { host, sent } = mountPanel("chat", { chats, messages }, { layout: "split", selectedChatId: "c1" });
    const list = ui(host, UI_MARKS.splitList);
    const detail = ui(host, UI_MARKS.splitDetail);
    const form = ui(host, UI_MARKS.chatPaneForm);
    fill(paneInput(host), " やあ ");
    pressEnter(paneInput(host));
    await settled();
    expect({
      split: host.querySelector(".split > .split-list") === list && host.querySelector(".split > .split-detail") === detail,
      list: textsOf(list ?? host, ".chat-title"),
      history: textsOf(detail ?? host, ".chat-message-text"),
      formInDetail: detail?.contains(form) ?? false,
      sent,
      input: paneInput(host)?.value,
    }).toEqual({
      split: true,
      list: ["Home", "調査"],
      history: ["こんにちは"],
      formInDetail: true,
      sent: [["c1", "やあ"]],
      input: "",
    });
  });

  it("th-split-chat: 送信に失敗すると本文が残り、空白だけの本文は送らない。送信のボタンでも送れる", async () => {
    const failed = mountPanel("chat", { chats, messages }, { layout: "split", sendResult: false });
    fill(paneInput(failed.host), "やあ");
    ui(failed.host, UI_MARKS.chatPaneSend)?.click();
    await settled();
    const blank = mountPanel("chat", { chats, messages }, { layout: "split" });
    fill(paneInput(blank.host), "   ");
    pressEnter(paneInput(blank.host));
    await settled();
    expect({ failedSent: failed.sent, kept: paneInput(failed.host)?.value, blankSent: blank.sent }).toEqual({
      failedSent: [["home", "やあ"]],
      kept: "やあ",
      blankSent: [],
    });
  });

  it("th-split-chat: 送信中のチャットの送信のフォームは data-sending を付け、入力と送信のボタンを押せない形で描き、押しても送らない。送信中でないチャットのフォームは押せる", async () => {
    const formState = (host: ParentNode) => ({
      sending: ui(host, UI_MARKS.chatPaneForm)?.getAttribute(CHAT_SENDING_ATTRIBUTE) ?? null,
      input: paneInput(host)?.disabled,
      send: (ui(host, UI_MARKS.chatPaneSend) as HTMLButtonElement | null)?.disabled,
    });
    const sending = mountPanel("chat", { chats, messages }, { layout: "split", selectedChatId: "c1", sendingChatIds: new Set(["c1"]) });
    const whileSending = formState(sending.host);
    fill(paneInput(sending.host), "やあ");
    pressEnter(paneInput(sending.host));
    ui(sending.host, UI_MARKS.chatPaneSend)?.click();
    await settled();
    const other = mountPanel("chat", { chats, messages }, { layout: "split", selectedChatId: "home", sendingChatIds: new Set(["c1"]) });
    expect({ whileSending, sent: sending.sent, other: formState(other.host) }).toEqual({
      whileSending: { sending: "true", input: true, send: true },
      sent: [],
      other: { sending: null, input: false, send: false },
    });
  });

  it("th-split-chat-narrow: 幅が狭いと一覧と履歴を縦に積み、送信のフォームは無い", () => {
    const { host } = mountPanel("chat", { chats, messages }, { layout: "sheet" });
    expect({
      form: ui(host, UI_MARKS.chatPaneForm),
      split: host.querySelector(".split"),
      list: host.querySelectorAll('[name="chat-select"]').length,
      view: host.querySelector(selectorOf(CHAT_VIEW)) !== null,
    }).toEqual({ form: null, split: null, list: 2, view: true });
  });

  const notices: readonly OrcaNotice[] = [
    { ...notice("n1", "古い", true, "done"), createdAt: "2026-12-14T01:02:00.000Z" },
    { ...notice("n2", "新しい", false, "error"), body: "詳細の本文", itemNumber: 12 },
  ];
  const pressedIds = (host: ParentNode): readonly (string | null)[] =>
    Array.from(host.querySelectorAll(".notice-select"), (row) => (row.getAttribute("aria-pressed") === "true" ? row.getAttribute("data-notice-id") : null));

  it("th-split-notices: 幅が広いと split-list に通知が新しい順に並び、先頭が選ばれて split-detail の notice-detail に題・種類・本文・日時・item の番号が出る。行を押すと選びなおす", () => {
    const { host } = mountPanel("notices", { notices }, { layout: "split" });
    const detail = ui(host, UI_MARKS.noticeDetail);
    const first = {
      order: Array.from(host.querySelectorAll(".notice-select"), (row) => row.getAttribute("data-notice-id")),
      pressed: pressedIds(host),
      detail: ui(host, UI_MARKS.splitDetail)?.contains(detail) ?? false,
      text: detail?.textContent ?? "",
    };
    host.querySelector<HTMLElement>('.notice-select[data-notice-id="n1"]')?.click();
    expect(first.order).toEqual(["n2", "n1"]);
    expect(first.pressed).toEqual(["n2", null]);
    expect(first.detail).toBe(true);
    expect(first.text).toContain("新しい");
    expect(first.text).toContain("詳細の本文");
    expect(first.text).toContain("item #12");
    expect(pressedIds(host)).toEqual([null, "n1"]);
    expect(ui(host, UI_MARKS.noticeDetail)?.textContent).toContain("古い");
  });

  it("th-split-notices: 詳細の日時は端末の時刻で 年/月/日 時:分 にし、月・日・時は 2 桁、秒は出さない", () => {
    const createdAt = new Date(2026, 0, 5, 9, 7, 30).toISOString();
    const { host } = mountPanel("notices", { notices: [{ ...notice("n1", "完了", false), createdAt }] }, { layout: "split" });
    expect(ui(host, UI_MARKS.noticeDetail)?.querySelector("time")?.textContent).toBe("2026/01/05 09:07");
  });

  it("th-split-notices: 選んだ通知が一覧から消えると先頭が選ばれ、一覧が空なら右ペインは UI_MESSAGES.splitEmpty だけ", () => {
    const gone = mountPanel("notices", { notices }, { layout: "split", selectedNoticeId: "gone" });
    const none = mountPanel("notices", { notices: [] }, { layout: "split" });
    expect({
      pressed: pressedIds(gone.host),
      emptyDetail: ui(none.host, UI_MARKS.splitDetail)?.textContent,
      noticeDetail: ui(none.host, UI_MARKS.noticeDetail),
    }).toEqual({ pressed: ["n2", null], emptyDetail: UI_MESSAGES.splitEmpty, noticeDetail: null });
  });

  it("th-split-notices: 幅が狭いと一覧だけを出し、行を押すと詳細に替わって先頭に split-back が付き、押すと一覧へ戻る", () => {
    const { host } = mountPanel("notices", { notices }, { layout: "sheet" });
    const listOnly = [ui(host, UI_MARKS.splitList) !== null, ui(host, UI_MARKS.noticeDetail), ui(host, UI_MARKS.splitBack)];
    host.querySelector<HTMLElement>('.notice-select[data-notice-id="n2"]')?.click();
    const detail = ui(host, UI_MARKS.splitDetail);
    const back = ui(host, UI_MARKS.splitBack);
    const opened = {
      backFirst: detail?.firstElementChild === back,
      backText: back?.textContent,
      text: ui(host, UI_MARKS.noticeDetail)?.textContent ?? "",
      list: ui(host, UI_MARKS.splitList),
    };
    back?.click();
    expect(listOnly).toEqual([true, null, null]);
    expect(opened.backFirst).toBe(true);
    expect(opened.backText).toBe(UI_MESSAGES.splitBack);
    expect(opened.text).toContain("item #12");
    expect(opened.list).toBe(null);
    expect([ui(host, UI_MARKS.splitList) !== null, ui(host, UI_MARKS.noticeDetail)]).toEqual([true, null]);
  });
});

describe("ペインの layout（sheet・stacked・split）", () => {
  const ui = (host: ParentNode, mark: string): HTMLElement | null => host.querySelector<HTMLElement>(selectorOf(mark));
  const countOf = (host: ParentNode, mark: string): number => host.querySelectorAll(selectorOf(mark)).length;
  const chats = [chat("c1", "調査", false), chat("home", "Home", true)];
  const messages = [message("m1", "home", "bot", "おはよう"), message("m2", "c1", "bot", "こんにちは")];
  const notices: readonly OrcaNotice[] = [notice("n1", "古い", true, "done"), { ...notice("n2", "新しい", false, "error"), body: "詳細の本文" }];
  const marksOf = (host: ParentNode): Record<string, number> => ({
    list: countOf(host, UI_MARKS.splitList),
    detail: countOf(host, UI_MARKS.splitDetail),
    back: countOf(host, UI_MARKS.splitBack),
    view: countOf(host, CHAT_VIEW),
    form: countOf(host, UI_MARKS.chatPaneForm),
  });

  it("th-orca-layouts: チャットの split は split-list と split-detail（chat-pane-form 付き）を並べ、data-layout が split", () => {
    const { host } = mountPanel("chat", { chats, messages }, { layout: "split" });
    expect(marksOf(host)).toEqual({ list: 1, detail: 1, back: 0, view: 1, form: 1 });
    expect(host.querySelector(".split")?.getAttribute("data-layout")).toBe("split");
    expect(ui(host, UI_MARKS.splitDetail)?.contains(ui(host, UI_MARKS.chatPaneForm))).toBe(true);
  });

  it("th-orca-layouts: チャットの stacked は chatDetailOpen=false で split-list だけを出し、true で split-back・chat-view・chat-pane-form だけを出す", () => {
    const closed = mountPanel("chat", { chats, messages }, { layout: "stacked", chatDetailOpen: false });
    const open = mountPanel("chat", { chats, messages }, { layout: "stacked", chatDetailOpen: true, selectedChatId: "c1" });
    expect(marksOf(closed.host)).toEqual({ list: 1, detail: 0, back: 0, view: 0, form: 0 });
    expect(marksOf(open.host)).toEqual({ list: 0, detail: 1, back: 1, view: 1, form: 1 });
    expect(closed.host.querySelector(".split")?.getAttribute("data-layout")).toBe("stacked");
    expect(open.host.querySelector(".split")?.getAttribute("data-layout")).toBe("stacked");
  });

  it("th-orca-layouts: チャットの stacked の戻るボタンは closeChatDetail を呼び、一覧へ戻る", () => {
    const { host, closedChat } = mountPanel("chat", { chats, messages }, { layout: "stacked", chatDetailOpen: true });
    ui(host, UI_MARKS.splitBack)?.click();
    expect(closedChat).toEqual([true]);
    expect(marksOf(host)).toEqual({ list: 1, detail: 0, back: 0, view: 0, form: 0 });
  });

  it("th-orca-layouts: チャットの sheet は送信のフォームが無く、.split を作らない", () => {
    const { host } = mountPanel("chat", { chats, messages }, { layout: "sheet" });
    expect(countOf(host, UI_MARKS.chatPaneForm)).toBe(0);
    expect(host.querySelector(".split")).toBe(null);
  });

  it("th-orca-layouts: 通知の stacked は noticeDetailOpen=true で詳細と戻るボタンだけ、false で一覧だけ。split は一覧と詳細", () => {
    const open = mountPanel("notices", { notices }, { layout: "stacked", noticeDetailOpen: true });
    const closed = mountPanel("notices", { notices }, { layout: "stacked", noticeDetailOpen: false });
    const split = mountPanel("notices", { notices }, { layout: "split" });
    expect([countOf(open.host, UI_MARKS.splitList), countOf(open.host, UI_MARKS.splitDetail), countOf(open.host, UI_MARKS.splitBack)]).toEqual([0, 1, 1]);
    expect([countOf(closed.host, UI_MARKS.splitList), countOf(closed.host, UI_MARKS.splitDetail)]).toEqual([1, 0]);
    expect([countOf(split.host, UI_MARKS.splitList), countOf(split.host, UI_MARKS.splitDetail)]).toEqual([1, 1]);
    expect(open.host.querySelector(".split")?.getAttribute("data-layout")).toBe("stacked");
    expect(split.host.querySelector(".split")?.getAttribute("data-layout")).toBe("split");
  });

  it("th-orca-layouts: 通知の sheet の .split は data-layout=sheet を持つ", () => {
    const { host } = mountPanel("notices", { notices }, { layout: "sheet" });
    expect(host.querySelector(".split")?.getAttribute("data-layout")).toBe("sheet");
  });
});

describe("Orca 未接続のチャットの案内", () => {
  it("th-chat-offline: 案内の文（role=status）と Orca・接続の設定を開くボタンを持ち、押すと openSettings に orca・connection が渡り、ORCA_ONLY_UI の印を含まない", () => {
    const opened: SettingsTabId[] = [];
    const host = document.createElement("div");
    host.append(...renderChatOffline({ openSettings: (tab) => opened.push(tab) }));
    const root = host.querySelector(selectorOf(UI_MARKS.chatOffline));
    root?.querySelector<HTMLElement>(selectorOf(UI_MARKS.chatOfflineOrca))?.click();
    root?.querySelector<HTMLElement>(selectorOf(UI_MARKS.chatOfflineConnection))?.click();
    expect(opened).toEqual(["orca", "connection"]);
    expect(root?.querySelector('[role="status"]')?.textContent).toBe(UI_MESSAGES.chatOffline);
    expect(root?.querySelector(selectorOf(UI_MARKS.chatOfflineOrca))?.textContent).toBe(UI_MESSAGES.chatOfflineOrca);
    expect(root?.querySelector(selectorOf(UI_MARKS.chatOfflineConnection))?.textContent).toBe(UI_MESSAGES.chatOfflineConnection);
    expect(orcaMarksIn(host)).toEqual([]);
  });
});

describe("「Orca を開く」ボタン", () => {
  it.each<PanelId>(["tasks", "chat", "notices"])("%s のパネルのボタンを押すと、開く操作が呼ばれる", (panel) => {
    const { host, openOrca } = mountPanel(panel);
    const open = host.querySelector<HTMLElement>(selectorOf(OPEN_BUTTON));
    open?.click();
    expect([openOrca.mock.calls.length, open?.textContent]).toEqual([1, UI_MESSAGES.openOrca]);
  });

  it("item スタックのカードのボタンを押すと、開く操作が呼ばれる", () => {
    const { root, openOrca } = mountStack({ items: [item(1, "確認", "needs-you")] });
    root.querySelector<HTMLElement>(selectorOf(OPEN_BUTTON))?.click();
    expect(openOrca.mock.calls.length).toBe(1);
  });

  it.each<readonly [PanelId, PanelLayout]>([
    ["tasks", "sheet"],
    ["chat", "sheet"],
    ["chat", "split"],
    ["chat", "stacked"],
    ["notices", "sheet"],
    ["notices", "split"],
    ["notices", "stacked"],
  ])("canOpenOrca が false の時、%s のパネル（layout %s）にボタンを置かない", (panel, layout) => {
    const { host } = mountPanel(panel, { chats: [], notices: [] }, { layout, canOpenOrca: false });
    expect(host.querySelector(selectorOf(OPEN_BUTTON))).toBe(null);
  });

  it("canOpenOrca が false の時、item スタックのカードにボタンを置かない", () => {
    const { root } = mountStack({ items: [item(1, "確認", "needs-you"), item(2, "作業", "in-progress")] }, "connected", false);
    expect({ cards: root.querySelectorAll('[data-card="item"]').length, buttons: root.querySelectorAll(selectorOf(OPEN_BUTTON)).length }).toEqual({
      cards: 2,
      buttons: 0,
    });
  });
});

describe("item スタック", () => {
  it("開いている item だけを、needs-you から順に積む", () => {
    const { root } = mountStack({
      items: [
        item(4, "予定", "planned"),
        item(3, "待ち", "waiting"),
        item(9, "完了", "done"),
        item(1, "確認", "needs-you"),
        item(2, "実装中", "in-progress"),
        item(8, "中止", "canceled"),
      ],
    });
    const cardTitles = textsOf(root, '[data-card="item"] .card-title');
    expect(cardTitles).toEqual(["確認", "実装中", "待ち", "予定"]);
  });

  it("スタックに item-stack の目印が付き、質問のあるカードにだけ question-card の目印が付く", () => {
    const { root } = mountStack({
      items: [item(1, "確認", "needs-you"), item(2, "実装中", "in-progress")],
      questions: [question({ id: "q1", itemNumber: 1 })],
    });
    const stack = root.querySelector(selectorOf(ITEM_STACK));
    const cardMarks = Array.from(root.querySelectorAll('[data-card="item"]'), (card) => card.getAttribute(UI_ATTRIBUTE));
    expect([stack?.children.length, cardMarks]).toEqual([2, [QUESTION_CARD, null]]);
  });

  it("item に付いた質問のカードで選択肢を選んで回答すると、質問の ID と選択が渡り、推奨の選択肢に印が付き、結果が返るとカードは回答済みの表示になる", async () => {
    const { root, answers } = mountStack({
      items: [item(1, "確認", "needs-you")],
      questions: [question({ id: "q1", itemNumber: 1, recommended: 0 })],
    });
    const recommendedIndex = Array.from(root.querySelectorAll('[data-question-id="q1"] .question-option')).findIndex(
      (option) => option.getAttribute("data-recommended") === "true",
    );
    optionsOf(root, "q1")[1]?.click();
    answerButtonOf(root, "q1")?.click();
    await settled();
    expect([answers, recommendedIndex]).toEqual([[["q1", [1], null]], 0]);
    expect([root.querySelectorAll(".question-answered").length, answerButtonOf(root, "q1")]).toEqual([1, null]);
  });

  it("複数選択の質問は複数を選べ、自由入力の欄があれば文字も渡る", () => {
    const { root, answers } = mountStack({
      items: [item(1, "確認", "needs-you")],
      questions: [
        question({
          id: "q2",
          itemNumber: 1,
          multi: true,
          allowFreeText: true,
          options: [
            { label: "A", detail: null },
            { label: "B", detail: null },
            { label: "C", detail: null },
          ],
        }),
      ],
    });
    const options = optionsOf(root, "q2");
    options[0]?.click();
    options[2]?.click();
    fill(control(root, "free-text"), "補足");
    answerButtonOf(root, "q2")?.click();
    expect([options.map((option) => option.type), answers]).toEqual([
      ["checkbox", "checkbox", "checkbox"],
      [["q2", [0, 2], "補足"]],
    ]);
  });

  it("単一選択の質問は選択を 1 つしか持てず、自由入力を許さない質問に自由入力の欄は無い", () => {
    const { root, answers } = mountStack({
      items: [item(1, "確認", "needs-you")],
      questions: [question({ id: "q1", itemNumber: 1 })],
    });
    const options = optionsOf(root, "q1");
    options[0]?.click();
    options[1]?.click();
    answerButtonOf(root, "q1")?.click();
    expect([options.map((option) => option.type), answers, control(root, "free-text")]).toEqual([
      ["radio", "radio"],
      [["q1", [1], null]],
      null,
    ]);
  });

  it("選択肢が 0 件の質問は、自由入力だけで回答できる", () => {
    const { root, answers } = mountStack({
      items: [item(1, "確認", "needs-you")],
      questions: [question({ id: "q-text", itemNumber: 1, options: [], allowFreeText: true })],
    });
    fill(control(root, "free-text"), "自由な答え");
    answerButtonOf(root, "q-text")?.click();
    expect(answers).toEqual([["q-text", [], "自由な答え"]]);
  });

  it("何も選ばず自由入力も空のまま回答を押しても、回答は渡らない", () => {
    const { root, answers } = mountStack({
      items: [item(1, "確認", "needs-you")],
      questions: [question({ id: "q1", itemNumber: 1, allowFreeText: true })],
    });
    const answer = answerButtonOf(root, "q1");
    answer?.click();
    fill(control(root, "free-text"), "   ");
    answer?.click();
    expect([answer !== null, answers, root.querySelectorAll(".question-answered").length]).toEqual([true, [], 0]);
  });

  it("自由入力の欄の文字数の上限は FIELD_CHAR_LIMITS の値で、上限を超える回答は渡らない", () => {
    const { root, answers } = mountStack({
      items: [item(1, "確認", "needs-you")],
      questions: [question({ id: "q1", itemNumber: 1, allowFreeText: true })],
    });
    fill(control(root, "free-text"), "あ".repeat(FIELD_CHAR_LIMITS.freeText + 1));
    answerButtonOf(root, "q1")?.click();
    expect([control(root, "free-text")?.getAttribute("maxlength"), answers]).toEqual([String(FIELD_CHAR_LIMITS.freeText), []]);
  });

  it("未接続の間は、item スタックと質問のカードの要素が DOM に無い", () => {
    const orca: Partial<OrcaData> = {
      items: [item(1, "確認", "needs-you")],
      questions: [question({ id: "q1", itemNumber: 1 }), question({ id: "q-free" })],
    };
    const { root, render } = mountStack(orca);
    const marksWhileConnected = orcaMarksIn(root);
    render(orca, "disconnected");
    expect(marksWhileConnected).toEqual(expect.arrayContaining([ITEM_STACK, QUESTION_CARD]));
    expect(root.querySelectorAll(`${selectorOf(ITEM_STACK)}, ${selectorOf(QUESTION_CARD)}`).length).toBe(0);
    expect(orcaMarksIn(root)).toEqual([]);
  });

  it("最初から未接続なら要素を置かず、接続中になると出る", () => {
    const orca: Partial<OrcaData> = { items: [item(1, "確認", "needs-you")] };
    const { root, render } = mountStack(orca, "disconnected");
    const whileDisconnected = orcaMarksIn(root);
    render(orca, "connected");
    expect([whileDisconnected, orcaMarksIn(root).includes(ITEM_STACK)]).toEqual([[], true]);
  });

  it("回答済みで受領を待つ質問のカードは、回答済みの表示になり、回答のボタンが無い", () => {
    const { root } = mountStack({
      items: [item(1, "確認", "needs-you")],
      questions: [question({ id: "q1", itemNumber: 1, answered: true })],
    });
    const answeredLabels = root.querySelectorAll(".question-answered");
    const answerButtons = root.querySelectorAll('[name="answer"]');
    expect([answeredLabels.length, answerButtons.length]).toEqual([1, 0]);
  });

  it("item に付かない質問と、開いている item に無い番号の質問は、単独の質問カードとしてスタックの先頭に出て、回答できる", () => {
    const { root, answers } = mountStack({
      items: [item(1, "確認", "needs-you"), item(9, "完了", "done")],
      questions: [
        question({ id: "q-free", itemNumber: null }),
        question({ id: "q-closed", itemNumber: 9 }),
        question({ id: "q-on", itemNumber: 1 }),
      ],
    });
    const cardKinds = Array.from(root.querySelectorAll("[data-card]"), (card) => card.getAttribute("data-card"));
    optionsOf(root, "q-free")[0]?.click();
    answerButtonOf(root, "q-free")?.click();
    expect([cardKinds.slice(0, 2), answers]).toEqual([
      ["question", "question"],
      [["q-free", [0], null]],
    ]);
    expect(cardKinds).toEqual(["question", "question", "item"]);
    expect(optionsOf(root, "q-on").length).toBe(2);
  });

  it("保存データに在る未回答の質問は、item が閉じていても、必ずどれかのカードに出る", () => {
    const questions = [
      question({ id: "q-null", itemNumber: null }),
      question({ id: "q-open", itemNumber: 1 }),
      question({ id: "q-closed", itemNumber: 9 }),
      question({ id: "q-unknown", itemNumber: 77 }),
    ];
    const { root } = mountStack({ items: [item(1, "確認", "needs-you"), item(9, "完了", "done")], questions });
    const shown = Array.from(root.querySelectorAll("[data-question-id]"), (block) => block.getAttribute("data-question-id"));
    expect(shown.toSorted()).toEqual(questions.map((entry) => entry.id).toSorted());
  });

  it("質問・選択肢・item の題に含まれる HTML の文字列は、要素にならず文字として出る", () => {
    const { root } = mountStack({
      items: [item(1, "<img src=x onerror=1>", "needs-you")],
      questions: [
        question({ id: "q1", itemNumber: 1, text: "<b>質問</b>", options: [{ label: "<i>案</i>", detail: "<u>詳細</u>" }] }),
      ],
    });
    expect([root.querySelectorAll("img, b, i, u").length, root.textContent?.includes("<b>質問</b>")]).toEqual([0, true]);
  });

  it("別のカードの item が変わって再描画されても、入力中のカードの選択と自由入力は残る", () => {
    const questions = [
      question({
        id: "q2",
        itemNumber: 1,
        multi: true,
        allowFreeText: true,
        options: [
          { label: "A", detail: null },
          { label: "B", detail: null },
        ],
      }),
    ];
    const { root, render } = mountStack({ items: [item(1, "確認", "needs-you"), item(2, "実装中", "in-progress")], questions });
    optionsOf(root, "q2")[1]?.click();
    fill(control(root, "free-text"), "書きかけ");
    render({ items: [item(1, "確認", "needs-you"), item(2, "実装中の題が変わった", "in-progress")], questions });
    expect([
      optionsOf(root, "q2").map((option) => option.checked),
      control(root, "free-text")?.value,
      textsOf(root, '[data-card="item"] .card-title'),
    ]).toEqual([[false, true], "書きかけ", ["確認", "実装中の題が変わった"]]);
  });

  it("同じ ID の質問が聞き直されて未回答に戻ると、回答できるカードに戻る", () => {
    const base: Partial<OrcaData> = { items: [item(1, "確認", "needs-you")] };
    const { root, render } = mountStack({ ...base, questions: [question({ id: "q1", itemNumber: 1, answered: true })] });
    const whileAnswered = answerButtonOf(root, "q1");
    render({ ...base, questions: [question({ id: "q1", itemNumber: 1, askedAt: "2026-12-15T10:00:00.000Z" })] });
    expect([whileAnswered === null, answerButtonOf(root, "q1") !== null]).toEqual([true, true]);
  });
});
