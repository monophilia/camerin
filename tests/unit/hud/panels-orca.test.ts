import { describe, expect, it, vi } from "vitest";
import { EMPTY_ORCA, EMPTY_STORE, FIELD_CHAR_LIMITS, ORCA_ONLY_UI, UI_ATTRIBUTE, UI_MESSAGES } from "../../../src/contract/types";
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
  StoreMutation,
  TaskState,
} from "../../../src/contract/types";
import { createItemStack } from "../../../src/renderer/hud/item-stack";
import { renderOrcaPanel } from "../../../src/renderer/hud/panels-orca";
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

const mountPanel = (panel: PanelId, orca: Partial<OrcaData> = {}, options: { readonly selectedChatId?: string | null } = {}) => {
  const mutations: StoreMutation[] = [];
  const openOrca = vi.fn<() => void>();
  const host = document.createElement("div");
  document.body.replaceChildren(host);
  const state: { view: OrcaPanelView } = {
    view: {
      store: { ...EMPTY_STORE, orca: { ...EMPTY_ORCA, ...orca } },
      selectedChatId: options.selectedChatId ?? null,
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
  };
  draw();
  return { host, mutations, openOrca };
};

const mountStack = (orca: Partial<OrcaData> = {}, link: OrcaLinkState = "connected") => {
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
