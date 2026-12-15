import { UI_ATTRIBUTE, UI_MESSAGES } from "../../contract/types";
import type {
  ChatMessage,
  ChatState,
  NoticeKind,
  ORCA_ONLY_UI,
  OrcaChat,
  OrcaNotice,
  OrcaTask,
  OutboxState,
  PanelId,
  StoreData,
  StoreMutation,
  TaskState,
} from "../../contract/types";

export type OrcaPanelView = {
  readonly store: StoreData;
  readonly selectedChatId: string | null;
};

export type OrcaPanelActions = {
  mutate(mutation: StoreMutation): void;
  openOrca(): void;
  selectChat(chatId: string): void;
};

type Attributes = Readonly<Record<string, string>>;
type Child = Node | string;

const orcaMark = (mark: (typeof ORCA_ONLY_UI)[number]): string => mark;
const CHAT_VIEW = orcaMark("chat-view");
const OPEN_BUTTON = orcaMark("orca-open-button");

const LABELS = {
  tasksEmpty: "タスクはありません。",
  noticesEmpty: "通知はありません。",
  chatsEmpty: "チャットはまだありません。",
  chats: "チャット",
} as const;

const TASK_STATE_LABELS: Readonly<Record<TaskState, string>> = {
  running: "実行中",
  succeeded: "成功",
  failed: "失敗",
  stopped: "停止",
};

const NOTICE_KIND_LABELS: Readonly<Record<NoticeKind, string>> = {
  done: "完了",
  error: "エラー",
  "needs-you": "要確認",
  info: "お知らせ",
};

const CHAT_STATE_LABELS: Readonly<Record<ChatState, string>> = {
  active: "進行中",
  idle: "待機中",
  closed: "終了",
};

const OUTBOX_STATE_LABELS: Readonly<Record<OutboxState, string>> = {
  queued: UI_MESSAGES.outboxQueued,
  pulled: UI_MESSAGES.outboxPulled,
  acked: UI_MESSAGES.outboxAcked,
};

const pad2 = (value: number): string => String(value).padStart(2, "0");

const make = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Attributes = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children.map((child) => (typeof child === "string" ? document.createTextNode(child) : child)));
  return element;
};

const empty = (message: string): HTMLElement => make("p", { class: "panel-empty", role: "status" }, [message]);

const section = (heading: string, children: readonly Child[]): HTMLElement =>
  make("section", { class: "panel-section" }, [make("h3", {}, [heading]), ...children]);

const openButton = (actions: OrcaPanelActions): HTMLButtonElement => {
  const element = make("button", { type: "button", [UI_ATTRIBUTE]: OPEN_BUTTON, class: "orca-open" }, [UI_MESSAGES.openOrca]);
  element.addEventListener("click", () => actions.openOrca());
  return element;
};

const outboxState = (state: OutboxState | undefined): readonly HTMLElement[] =>
  state === undefined ? [] : [make("span", { class: "outbox-state", "data-state": state }, [OUTBOX_STATE_LABELS[state]])];

const tasksPanel = (tasks: readonly OrcaTask[], actions: OrcaPanelActions): readonly HTMLElement[] => {
  const rows = tasks.map((entry) =>
    make("li", { class: "task-row", "data-state": entry.state }, [
      make("span", { class: "task-title" }, [entry.title]),
      make("span", { class: "task-state" }, [TASK_STATE_LABELS[entry.state]]),
    ]),
  );
  return [rows.length === 0 ? empty(LABELS.tasksEmpty) : make("ul", { class: "panel-list" }, rows), openButton(actions)];
};

const noticeRow = (entry: OrcaNotice): HTMLElement =>
  make("li", { class: "notice-row", "data-read": String(entry.read), "data-kind": entry.kind }, [
    make("span", { class: "notice-kind" }, [NOTICE_KIND_LABELS[entry.kind]]),
    make("span", { class: "notice-title" }, [entry.title]),
    ...(entry.body === null ? [] : [make("p", { class: "notice-body" }, [entry.body])]),
  ]);

const noticesPanel = (notices: readonly OrcaNotice[], actions: OrcaPanelActions): readonly HTMLElement[] => {
  const rows = notices.toReversed().map(noticeRow);
  return [rows.length === 0 ? empty(LABELS.noticesEmpty) : make("ul", { class: "panel-list" }, rows), openButton(actions)];
};

const messageTime = (at: string): readonly HTMLElement[] => {
  const date = new Date(at);
  return Number.isNaN(date.getTime())
    ? []
    : [make("time", { class: "chat-message-time", datetime: at }, [`${pad2(date.getHours())}:${pad2(date.getMinutes())}`])];
};

const chatMessageRow = (entry: ChatMessage, states: ReadonlyMap<string, OutboxState>): HTMLElement =>
  make("li", { class: "chat-message", "data-role": entry.role }, [
    make("span", { class: "chat-message-text" }, [entry.text]),
    ...messageTime(entry.at),
    ...(entry.role === "user" ? outboxState(states.get(entry.id)) : []),
  ]);

const chatView = (chat: OrcaChat, store: StoreData): HTMLElement => {
  const states = new Map(store.orca.outbox.flatMap((entry) => (entry.kind === "message" ? [[entry.messageId, entry.state] as const] : [])));
  const rows = store.orca.messages.filter((entry) => entry.chatId === chat.id).map((entry) => chatMessageRow(entry, states));
  return make("section", { [UI_ATTRIBUTE]: CHAT_VIEW, class: "chat-view", "aria-label": chat.title }, [
    rows.length === 0 ? empty(UI_MESSAGES.chatEmpty) : make("ul", { class: "panel-list chat-messages" }, rows),
  ]);
};

const chatList = (chats: readonly OrcaChat[], selected: OrcaChat, actions: OrcaPanelActions): HTMLElement => {
  const rows = chats.map((chat) => {
    const select = make("button", {
      type: "button",
      name: "chat-select",
      class: "chat-select",
      "data-chat-id": chat.id,
      "data-state": chat.state,
      "aria-pressed": String(chat.id === selected.id),
    }, [
      make("span", { class: "chat-title" }, [chat.title]),
      ...(chat.isHome ? [make("span", { class: "chat-home" }, [UI_MESSAGES.chatHome])] : []),
      make("span", { class: "chat-state" }, [CHAT_STATE_LABELS[chat.state]]),
      ...(chat.summary === null ? [] : [make("span", { class: "chat-summary" }, [chat.summary])]),
    ]);
    select.addEventListener("click", () => actions.selectChat(chat.id));
    return make("li", {}, [select]);
  });
  return make("ul", { class: "panel-list chat-list" }, rows);
};

const chatPanel = (view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  const chats = view.store.orca.chats.toSorted((a, b) => Number(b.isHome) - Number(a.isHome));
  const selected = chats.find((chat) => chat.id === view.selectedChatId) ?? chats[0];
  return [
    section(LABELS.chats, selected === undefined ? [empty(LABELS.chatsEmpty)] : [chatList(chats, selected, actions), chatView(selected, view.store)]),
    openButton(actions),
  ];
};

export const renderOrcaPanel = (panel: PanelId, view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  switch (panel) {
    case "tasks":
      return tasksPanel(view.store.orca.tasks, actions);
    case "notices":
      return noticesPanel(view.store.orca.notices, actions);
    case "chat":
      return chatPanel(view, actions);
    case "schedule":
    case "news":
    case "settings":
    case "todo":
      return [];
  }
};
