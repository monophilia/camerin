import { FIELD_CHAR_LIMITS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import { bindChatSend, CHAT_SENDING_ATTRIBUTE } from "./chat-send";
import { dateTimeText } from "./date-time";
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
  PanelLayout,
  SettingsTabId,
  StoreData,
  StoreMutation,
  TaskState,
} from "../../contract/types";

export type OrcaPanelView = {
  readonly store: StoreData;
  readonly selectedChatId: string | null;
  readonly layout: PanelLayout;
  readonly chatDetailOpen: boolean;
  readonly selectedNoticeId: string | null;
  readonly noticeDetailOpen: boolean;
  readonly canOpenOrca: boolean;
  readonly sendingChatIds: ReadonlySet<string>;
};

export type OrcaPanelActions = {
  mutate(mutation: StoreMutation): void;
  openOrca(): void;
  selectChat(chatId: string): void;
  sendChat(chatId: string, text: string): Promise<boolean>;
  selectNotice(id: string | null): void;
  closeDetail(): void;
  closeChatDetail(): void;
  openSettings(tab: SettingsTabId): void;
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
  message: "メッセージ",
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

const openButton = (view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLButtonElement[] => {
  if (!view.canOpenOrca) return [];
  const element = make("button", { type: "button", [UI_ATTRIBUTE]: OPEN_BUTTON, class: "orca-open" }, [UI_MESSAGES.openOrca]);
  element.addEventListener("click", () => actions.openOrca());
  return [element];
};

const outboxState = (state: OutboxState | undefined): readonly HTMLElement[] =>
  state === undefined ? [] : [make("span", { class: "outbox-state", "data-state": state }, [OUTBOX_STATE_LABELS[state]])];

const tasksPanel = (view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  const rows = view.store.orca.tasks.map((entry: OrcaTask) =>
    make("li", { class: "task-row", "data-state": entry.state }, [
      make("span", { class: "task-title" }, [entry.title]),
      make("span", { class: "task-state" }, [TASK_STATE_LABELS[entry.state]]),
    ]),
  );
  return [rows.length === 0 ? empty(LABELS.tasksEmpty) : make("ul", { class: "panel-list" }, rows), ...openButton(view, actions)];
};

const noticeRow = (entry: OrcaNotice, selected: OrcaNotice, actions: OrcaPanelActions): HTMLElement => {
  const select = make("button", {
    type: "button",
    class: "notice-select",
    [UI_ATTRIBUTE]: UI_MARKS.noticeSelect,
    "data-notice-id": entry.id,
    "aria-pressed": String(entry.id === selected.id),
  }, [
    make("span", { class: "notice-kind" }, [NOTICE_KIND_LABELS[entry.kind]]),
    make("span", { class: "notice-title" }, [entry.title]),
  ]);
  select.addEventListener("click", () => actions.selectNotice(entry.id));
  return make("li", { class: "notice-row", "data-read": String(entry.read), "data-kind": entry.kind }, [select]);
};

const backButton = (onBack: () => void): HTMLButtonElement => {
  const back = make("button", { type: "button", class: "split-back", [UI_ATTRIBUTE]: UI_MARKS.splitBack }, [UI_MESSAGES.splitBack]);
  back.addEventListener("click", onBack);
  return back;
};

const noticeDetail = (entry: OrcaNotice, actions: OrcaPanelActions, withBack: boolean): readonly HTMLElement[] => {
  const back = backButton(() => actions.closeDetail());
  const detail = make("article", { class: "notice-detail", [UI_ATTRIBUTE]: UI_MARKS.noticeDetail, "data-kind": entry.kind }, [
    make("h3", { class: "notice-detail-title" }, [entry.title]),
    make("span", { class: "notice-kind" }, [NOTICE_KIND_LABELS[entry.kind]]),
    ...(entry.body === null ? [] : [make("p", { class: "notice-body" }, [entry.body])]),
    make("time", { class: "notice-time", datetime: entry.createdAt }, [dateTimeText(entry.createdAt) ?? entry.createdAt]),
    ...(entry.itemNumber === null ? [] : [make("span", { class: "notice-item" }, [`${UI_MESSAGES.noticeItemPrefix}${entry.itemNumber}`])]),
  ]);
  return withBack ? [back, detail] : [detail];
};

const splitPane = (mark: string, className: string, children: readonly Child[]): HTMLElement =>
  make("div", { class: className, [UI_ATTRIBUTE]: mark }, children);

const noticesPanel = (view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  const notices = view.store.orca.notices.toReversed();
  const selected = notices.find((entry) => entry.id === view.selectedNoticeId) ?? notices[0];
  const list = splitPane(UI_MARKS.splitList, "split-list", [
    notices.length === 0 || selected === undefined
      ? empty(LABELS.noticesEmpty)
      : make("ul", { class: "panel-list notice-list" }, notices.map((entry) => noticeRow(entry, selected, actions))),
    ...openButton(view, actions),
  ]);
  const detail = splitPane(
    UI_MARKS.splitDetail,
    "split-detail",
    selected === undefined ? [empty(UI_MESSAGES.splitEmpty)] : noticeDetail(selected, actions, view.layout !== "split"),
  );
  const side = view.layout !== "split";
  const detailOnly = side && view.noticeDetailOpen && selected !== undefined;
  const panes = side ? (detailOnly ? [detail] : [list]) : [list, detail];
  return [make("div", { class: "split", "data-layout": view.layout, "data-detail": String(!side || detailOnly) }, panes)];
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

const chatPaneForm = (chat: OrcaChat, sending: boolean, actions: OrcaPanelActions): HTMLFormElement => {
  const input = make("input", {
    type: "text",
    name: UI_MARKS.chatPaneInput,
    [UI_ATTRIBUTE]: UI_MARKS.chatPaneInput,
    maxlength: String(FIELD_CHAR_LIMITS.text),
    autocomplete: "off",
    placeholder: UI_MESSAGES.chatPlaceholder,
    "aria-label": LABELS.message,
  });
  const button = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.chatPaneSend }, [UI_MESSAGES.chatSend]);
  input.toggleAttribute("disabled", sending);
  button.toggleAttribute("disabled", sending);
  const form = make(
    "form",
    {
      class: "chat-pane-form",
      [UI_ATTRIBUTE]: UI_MARKS.chatPaneForm,
      "aria-label": LABELS.message,
      ...(sending ? { [CHAT_SENDING_ATTRIBUTE]: "true" } : {}),
    },
    [input, button],
  );
  bindChatSend({ form, input, button }, (text) => actions.sendChat(chat.id, text));
  return form;
};

const chatPanel = (view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  const chats = view.store.orca.chats.toSorted((a, b) => Number(b.isHome) - Number(a.isHome));
  const selected = chats.find((chat) => chat.id === view.selectedChatId) ?? chats[0];
  if (view.layout === "sheet") {
    return [
      section(LABELS.chats, selected === undefined ? [empty(LABELS.chatsEmpty)] : [chatList(chats, selected, actions), chatView(selected, view.store)]),
      ...openButton(view, actions),
    ];
  }
  const list = splitPane(UI_MARKS.splitList, "split-list", [
    selected === undefined ? empty(LABELS.chatsEmpty) : chatList(chats, selected, actions),
    ...openButton(view, actions),
  ]);
  const detail = splitPane(
    UI_MARKS.splitDetail,
    "split-detail",
    selected === undefined
      ? [empty(UI_MESSAGES.splitEmpty)]
      : [
          ...(view.layout === "stacked" ? [backButton(() => actions.closeChatDetail())] : []),
          chatView(selected, view.store),
          chatPaneForm(selected, view.sendingChatIds.has(selected.id), actions),
        ],
  );
  const detailOnly = view.layout === "stacked" && view.chatDetailOpen && selected !== undefined;
  const panes = view.layout === "stacked" ? (detailOnly ? [detail] : [list]) : [list, detail];
  return [make("div", { class: "split", "data-layout": view.layout, "data-detail": String(view.layout === "split" || detailOnly) }, panes)];
};

export const renderChatOffline = (actions: Pick<OrcaPanelActions, "openSettings">): readonly HTMLElement[] => {
  const orca = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.chatOfflineOrca }, [UI_MESSAGES.chatOfflineOrca]);
  orca.addEventListener("click", () => actions.openSettings("orca"));
  const connection = make("button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.chatOfflineConnection }, [UI_MESSAGES.chatOfflineConnection]);
  connection.addEventListener("click", () => actions.openSettings("connection"));
  return [
    make("section", { class: "chat-offline", [UI_ATTRIBUTE]: UI_MARKS.chatOffline }, [
      make("p", { role: "status" }, [UI_MESSAGES.chatOffline]),
      orca,
      connection,
    ]),
  ];
};

export const renderOrcaPanel = (panel: PanelId, view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  switch (panel) {
    case "tasks":
      return tasksPanel(view, actions);
    case "notices":
      return noticesPanel(view, actions);
    case "chat":
      return chatPanel(view, actions);
    case "schedule":
    case "news":
    case "settings":
    case "todo":
      return [];
  }
};
