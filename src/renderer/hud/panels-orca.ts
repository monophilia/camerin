import {
  FIELD_CHAR_LIMITS,
  REQUEST_KINDS,
  REQUEST_PRIORITIES,
  UI_ATTRIBUTE,
  UI_MESSAGES,
} from "../../contract/types";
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
  RequestItem,
  RequestStatus,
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
  requestForm: "依頼を作る",
  requestList: "登録済みの依頼",
  message: "メッセージ",
  send: "送信",
  title: "件名",
  kind: "種別",
  priority: "優先度",
  detail: "内容",
  destination: "送り先のチャット",
  noDestination: "指定なし",
  create: "依頼する",
  claimedBy: "担当",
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

const REQUEST_STATUS_LABELS: Readonly<Record<RequestStatus, string>> = {
  open: "未着手",
  claimed: "対応中",
  done: "完了",
};

const OUTBOX_STATE_LABELS: Readonly<Record<OutboxState, string>> = {
  queued: UI_MESSAGES.outboxQueued,
  pulled: UI_MESSAGES.outboxPulled,
  acked: UI_MESSAGES.outboxAcked,
};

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

const labeled = (label: string, control: HTMLElement): HTMLLabelElement =>
  make("label", { class: "field" }, [make("span", {}, [label]), control]);

const submitButton = (name: string, label: string): HTMLButtonElement =>
  make("button", { type: "submit", name }, [label]);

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
  if (notices.some((entry) => !entry.read)) actions.mutate({ op: "notice.read-all" });
  const rows = notices.toReversed().map(noticeRow);
  return [rows.length === 0 ? empty(LABELS.noticesEmpty) : make("ul", { class: "panel-list" }, rows), openButton(actions)];
};

const chatMessageRow = (entry: ChatMessage, states: ReadonlyMap<string, OutboxState>): HTMLElement =>
  make("li", { class: "chat-message", "data-role": entry.role }, [
    make("span", { class: "chat-message-text" }, [entry.text]),
    ...(entry.role === "user" ? outboxState(states.get(entry.id)) : []),
  ]);

const chatView = (chat: OrcaChat, store: StoreData, actions: OrcaPanelActions): HTMLElement => {
  const states = new Map(store.orca.outbox.flatMap((entry) => (entry.kind === "message" ? [[entry.messageId, entry.state] as const] : [])));
  const rows = store.orca.messages.filter((entry) => entry.chatId === chat.id).map((entry) => chatMessageRow(entry, states));
  const input = make("input", {
    type: "text",
    name: "chat-text",
    maxlength: String(FIELD_CHAR_LIMITS.text),
    autocomplete: "off",
    "aria-label": LABELS.message,
  });
  const form = make("form", { class: "chat-form" }, [input, submitButton("chat-send", LABELS.send)]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (text === "" || text.length > FIELD_CHAR_LIMITS.text) return;
    actions.mutate({ op: "chat.send", chatId: chat.id, text });
    form.reset();
  });
  return make("section", { [UI_ATTRIBUTE]: CHAT_VIEW, class: "chat-view", "aria-label": chat.title }, [
    make("ul", { class: "panel-list chat-messages" }, rows),
    form,
  ]);
};

const chatList = (chats: readonly OrcaChat[], selected: OrcaChat | undefined, actions: OrcaPanelActions): HTMLElement => {
  const rows = chats.map((chat) => {
    const select = make("button", {
      type: "button",
      name: "chat-select",
      class: "chat-select",
      "data-chat-id": chat.id,
      "data-state": chat.state,
      "aria-pressed": String(chat.id === selected?.id),
    }, [
      make("span", { class: "chat-title" }, [chat.title]),
      make("span", { class: "chat-state" }, [CHAT_STATE_LABELS[chat.state]]),
      ...(chat.summary === null ? [] : [make("span", { class: "chat-summary" }, [chat.summary])]),
    ]);
    select.addEventListener("click", () => actions.selectChat(chat.id));
    return make("li", {}, [select]);
  });
  return make("ul", { class: "panel-list chat-list" }, rows);
};

const requestForm = (chats: readonly OrcaChat[], selected: OrcaChat | undefined, actions: OrcaPanelActions): HTMLFormElement => {
  const title = make("input", { type: "text", name: "request-title", maxlength: String(FIELD_CHAR_LIMITS.title), autocomplete: "off" });
  const kind = make("select", { name: "request-kind" }, REQUEST_KINDS.map((value) => make("option", { value }, [value])));
  const priority = make("select", { name: "request-priority" }, REQUEST_PRIORITIES.map((value) => make("option", { value }, [value])));
  const detail = make("textarea", { name: "request-detail", rows: "3", maxlength: String(FIELD_CHAR_LIMITS.detail) });
  const destination = make("select", { name: "request-chat" }, [
    make("option", { value: "" }, [LABELS.noDestination]),
    ...chats.map((chat) => make("option", chat.id === selected?.id ? { value: chat.id, selected: "" } : { value: chat.id }, [chat.title])),
  ]);
  const form = make("form", { class: "panel-form" }, [
    labeled(LABELS.title, title),
    labeled(LABELS.kind, kind),
    labeled(LABELS.priority, priority),
    labeled(LABELS.detail, detail),
    labeled(LABELS.destination, destination),
    submitButton("request-create", LABELS.create),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const requestTitle = title.value.trim();
    const requestDetail = detail.value.trim();
    const requestKind = REQUEST_KINDS.find((value) => value === kind.value);
    const requestPriority = REQUEST_PRIORITIES.find((value) => value === priority.value);
    const invalid =
      requestTitle === "" ||
      requestTitle.length > FIELD_CHAR_LIMITS.title ||
      requestDetail.length > FIELD_CHAR_LIMITS.detail ||
      requestKind === undefined ||
      requestPriority === undefined;
    if (invalid) return;
    actions.mutate({
      op: "request.create",
      title: requestTitle,
      kind: requestKind,
      priority: requestPriority,
      detail: requestDetail,
      chatId: destination.value === "" ? null : destination.value,
    });
    form.reset();
  });
  return form;
};

const requestRow = (request: RequestItem, states: ReadonlyMap<string, OutboxState>): HTMLElement =>
  make("li", { class: "request-row", "data-status": request.status }, [
    make("span", { class: "request-title" }, [request.title]),
    make("span", { class: "request-meta" }, [`${request.kind} · ${request.priority}`]),
    make("span", { class: "request-status" }, [REQUEST_STATUS_LABELS[request.status]]),
    ...(request.claimedBy === null ? [] : [make("span", { class: "request-claimed-by" }, [`${LABELS.claimedBy} ${request.claimedBy}`])]),
    ...outboxState(states.get(request.id)),
    make("ul", { class: "request-replies" }, request.replies.map((reply) => make("li", { class: "request-reply" }, [reply.text]))),
  ]);

const requestsPanel = (view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  const { store } = view;
  const chats = store.orca.chats.toSorted((a, b) => Number(b.isHome) - Number(a.isHome));
  const selected = chats.find((chat) => chat.id === view.selectedChatId) ?? chats[0];
  const states = new Map(store.orca.outbox.flatMap((entry) => (entry.kind === "request" ? [[entry.requestId, entry.state] as const] : [])));
  const chatSection =
    selected === undefined
      ? [empty(LABELS.chatsEmpty)]
      : [chatList(chats, selected, actions), chatView(selected, store, actions)];
  return [
    section(LABELS.chats, chatSection),
    section(LABELS.requestForm, [requestForm(chats, selected, actions)]),
    section(LABELS.requestList, [make("ul", { class: "panel-list" }, store.requests.toReversed().map((request) => requestRow(request, states)))]),
    openButton(actions),
  ];
};

export const renderOrcaPanel = (panel: PanelId, view: OrcaPanelView, actions: OrcaPanelActions): readonly HTMLElement[] => {
  switch (panel) {
    case "tasks":
      return tasksPanel(view.store.orca.tasks, actions);
    case "notices":
      return noticesPanel(view.store.orca.notices, actions);
    case "requests":
      return requestsPanel(view, actions);
    case "schedule":
    case "news":
    case "weather":
    case "login":
    case "settings":
      return [];
  }
};
