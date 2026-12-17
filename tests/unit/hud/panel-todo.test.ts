import { describe, expect, it, vi } from "vitest";
import { FIELD_CHAR_LIMITS, UI_ATTRIBUTE, UI_MESSAGES } from "../../../src/contract/types";
import type { OrcaLinkState, OrcaSendTodoRequest, StoreMutation, TodoItem } from "../../../src/contract/types";
import { capturePanelState, restorePanelState } from "../../../src/renderer/app/panel-state";
import { todoPanel } from "../../../src/renderer/hud/panel-todo";
import type { TodoPanelActions } from "../../../src/renderer/hud/panel-todo";

const AT = "2026-12-15T09:00:00.000Z";
const SENT_AT = "2026-12-15T09:30:00.000Z";
const SEND_MARK = "todo-send";

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement;

const todo = (id: string, title: string, patch: Partial<TodoItem> = {}): TodoItem => ({
  id,
  title,
  memo: "",
  done: false,
  createdAt: AT,
  sentAt: null,
  ...patch,
});

const mount = (todos: readonly TodoItem[], link: OrcaLinkState = "connected", override: Partial<TodoPanelActions> = {}) => {
  const mutations: StoreMutation[] = [];
  const sent: OrcaSendTodoRequest[] = [];
  const actions: TodoPanelActions = {
    mutate: (mutation) => {
      mutations.push(mutation);
    },
    sendTodo: async (request) => {
      sent.push(request);
      return true;
    },
    ...override,
  };
  const host = document.createElement("div");
  host.append(...todoPanel({ todos, link }, actions));
  document.body.replaceChildren(host);
  return { host, mutations, sent };
};

const control = (host: ParentNode, name: string): Control | null => host.querySelector<Control>(`[name="${name}"]`);

const fill = (element: Control | null, value: string): void => {
  if (element === null) return;
  element.value = value;
  element.dispatchEvent(new Event("input", { bubbles: true }));
};

const rowOf = (host: ParentNode, id: string): HTMLElement | null => host.querySelector<HTMLElement>(`[data-todo-id="${id}"]`);

const sendButtons = (host: ParentNode): readonly HTMLButtonElement[] =>
  Array.from(host.querySelectorAll<HTMLButtonElement>(`[${UI_ATTRIBUTE}="${SEND_MARK}"]`));

describe("Todo のパネル", () => {
  it("th-todo-add: 題とメモを入れて追加を押すと todo.add を出し、題が空の間は追加を押せない", () => {
    const { host, mutations } = mount([]);
    const add = control(host, "add");
    const disabledWhenEmpty = add?.disabled;
    fill(control(host, "title"), "牛乳を買う");
    fill(control(host, "memo"), "低脂肪");
    add?.click();
    expect({ mutations, disabledWhenEmpty }).toEqual({
      mutations: [{ op: "todo.add", title: "牛乳を買う", memo: "低脂肪" }],
      disabledWhenEmpty: true,
    });
  });

  it.each(["", "   ", "\n"])("th-todo-add: 題が %j のままでは、追加のボタンは押せず、todo.add を出さない", (title) => {
    const { host, mutations } = mount([]);
    fill(control(host, "title"), title);
    control(host, "add")?.click();
    expect({ disabled: control(host, "add")?.disabled, mutations }).toEqual({ disabled: true, mutations: [] });
  });

  it("th-todo-add: 題を入れると追加が押せ、前後の空白は除いて渡り、題を消すとまた押せなくなる", () => {
    const { host, mutations } = mount([]);
    const title = control(host, "title");
    fill(title, "  牛乳を買う  ");
    const enabled = control(host, "add")?.disabled === false;
    control(host, "add")?.click();
    fill(title, "");
    expect({ enabled, mutations, disabledAfterClear: control(host, "add")?.disabled }).toEqual({
      enabled: true,
      mutations: [{ op: "todo.add", title: "牛乳を買う", memo: "" }],
      disabledAfterClear: true,
    });
  });

  it("th-todo-add: 入力欄の文字数の上限は FIELD_CHAR_LIMITS の値で、メモは複数行の欄", () => {
    const { host } = mount([]);
    const title = host.querySelector<HTMLInputElement>('input[name="title"]');
    const memo = host.querySelector<HTMLTextAreaElement>('textarea[name="memo"]');
    expect({ title: title?.maxLength, memo: memo?.maxLength, memoTag: memo?.tagName }).toEqual({
      title: FIELD_CHAR_LIMITS.title,
      memo: FIELD_CHAR_LIMITS.memo,
      memoTag: "TEXTAREA",
    });
  });

  it("th-todo-add: パネルを描き直して書きかけの題を戻した時も、題が入っていれば追加が押せる", async () => {
    const first = mount([]);
    fill(control(first.host, "title"), "書きかけ");
    const kept = capturePanelState(first.host);
    const second = mount([]);
    restorePanelState(second.host, kept);
    await vi.waitFor(() => expect(control(second.host, "add")?.disabled).toBe(false));
    expect(control(second.host, "title")?.value).toBe("書きかけ");
  });

  it("th-todo-add: 描き直しで戻した書きかけを追加すると、題とメモの欄は空に戻り、追加はまた押せなくなる", async () => {
    const first = mount([]);
    fill(control(first.host, "title"), "書きかけ");
    fill(control(first.host, "memo"), "メモ書き");
    const kept = capturePanelState(first.host);
    const second = mount([]);
    restorePanelState(second.host, kept);
    await vi.waitFor(() => expect(control(second.host, "add")?.disabled).toBe(false));
    control(second.host, "add")?.click();
    expect({
      mutations: second.mutations,
      title: control(second.host, "title")?.value,
      memo: control(second.host, "memo")?.value,
      disabled: control(second.host, "add")?.disabled,
    }).toEqual({ mutations: [{ op: "todo.add", title: "書きかけ", memo: "メモ書き" }], title: "", memo: "", disabled: true });
  });

  it("th-todo-rows: 一覧は足した順で、チェックで todo.toggle、削除で todo.delete を出し、0 件の時は「Todo はまだありません。」", () => {
    const { host, mutations } = mount([todo("1", "a"), todo("2", "b", { done: true })]);
    const titles = Array.from(host.querySelectorAll(".todo-title"), (title) => title.textContent);
    control(rowOf(host, "1") ?? host, "done")?.click();
    control(rowOf(host, "2") ?? host, "delete")?.click();
    const empty = mount([]).host.querySelector('[role="status"]')?.textContent;
    expect({ titles, mutations, empty }).toEqual({
      titles: ["a", "b"],
      mutations: [
        { op: "todo.toggle", id: "1" },
        { op: "todo.delete", id: "2" },
      ],
      empty: "Todo はまだありません。",
    });
  });

  it("th-todo-rows: 完了の行はチェックが入り、メモは在る行にだけ出る。題に含まれる HTML の文字列は要素にならず文字として出る", () => {
    const html = "<img src=x onerror=1>";
    const { host } = mount([todo("1", html, { memo: "メモ" }), todo("2", "done", { done: true })]);
    expect({
      checked: Array.from(host.querySelectorAll<HTMLInputElement>('[name="done"]'), (box) => box.checked),
      rowDone: Array.from(host.querySelectorAll("[data-todo-id]"), (row) => row.getAttribute("data-done")),
      memos: Array.from(host.querySelectorAll(".todo-memo"), (memo) => memo.textContent),
      images: host.querySelectorAll("img").length,
      title: host.querySelector(".todo-title")?.textContent,
    }).toEqual({ checked: [false, true], rowDone: ["false", "true"], memos: ["メモ"], images: 0, title: html });
  });

  it("th-todo-send: 接続中は行に送信のボタンが在り、押すと orcaSendTodo をその id で呼ぶ。sentAt が在る行は「送信済み」を出す。未接続では送信のボタンが DOM に無い", () => {
    const todos = [todo("1", "a"), todo("2", "b", { sentAt: SENT_AT })];
    const connected = mount(todos);
    sendButtons(rowOf(connected.host, "1") ?? connected.host)[0]?.click();
    const sentLabel = rowOf(connected.host, "2")?.querySelector(".todo-sent")?.textContent;
    const hiddenWhenDisconnected = sendButtons(mount(todos, "disconnected").host).length === 0;
    expect({ sent: connected.sent, sentLabel, hiddenWhenDisconnected }).toEqual({
      sent: [{ todoId: "1" }],
      sentLabel: "送信済み",
      hiddenWhenDisconnected: true,
    });
  });

  it("th-todo-send: 送信のボタンは送信済みの行にも在り（送り直せる）、「送信済み」が出るのは sentAt が在る行だけ", () => {
    const { host } = mount([todo("1", "a"), todo("2", "b", { sentAt: SENT_AT })]);
    expect({
      buttons: sendButtons(host).map((button) => [button.closest("[data-todo-id]")?.getAttribute("data-todo-id"), button.textContent]),
      sentLabels: Array.from(host.querySelectorAll("[data-todo-id]"), (row) => row.querySelector(".todo-sent")?.textContent ?? null),
    }).toEqual({
      buttons: [
        ["1", UI_MESSAGES.todoSend],
        ["2", UI_MESSAGES.todoSend],
      ],
      sentLabels: [null, UI_MESSAGES.todoSent],
    });
  });

  it("th-todo-send: 未接続でも、送信済みの表示と、完了・削除・登録の操作は使える", () => {
    const { host, mutations } = mount([todo("1", "a", { sentAt: SENT_AT })], "disconnected");
    control(host, "done")?.click();
    control(host, "delete")?.click();
    fill(control(host, "title"), "b");
    control(host, "add")?.click();
    expect({ sentLabel: host.querySelector(".todo-sent")?.textContent, ops: mutations.map((mutation) => mutation.op) }).toEqual({
      sentLabel: UI_MESSAGES.todoSent,
      ops: ["todo.toggle", "todo.delete", "todo.add"],
    });
  });

  it("th-todo-send: 送っている間はその行の送信のボタンを押せず、終わると押せる。ほかの行のボタンは押せる", async () => {
    const calls: OrcaSendTodoRequest[] = [];
    const finish = { current: (_ok: boolean): void => undefined };
    const pending = new Promise<boolean>((resolve) => {
      finish.current = resolve;
    });
    const { host } = mount([todo("1", "a"), todo("2", "b")], "connected", {
      sendTodo: (request) => {
        calls.push(request);
        return pending;
      },
    });
    const [first, second] = sendButtons(host);
    first?.click();
    first?.click();
    const during = [first?.disabled, second?.disabled];
    finish.current(false);
    await vi.waitFor(() => expect(first?.disabled).toBe(false));
    expect({ calls, during }).toEqual({ calls: [{ todoId: "1" }], during: [true, false] });
  });
});
