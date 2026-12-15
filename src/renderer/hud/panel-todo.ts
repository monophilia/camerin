import { FIELD_CHAR_LIMITS, UI_ATTRIBUTE, UI_MESSAGES } from "../../contract/types";
import type { ORCA_ONLY_UI, OrcaLinkState, OrcaSendTodoRequest, StoreMutation, TodoItem } from "../../contract/types";
import { createIcon } from "./icons";

export type TodoPanelView = {
  readonly todos: readonly TodoItem[];
  readonly link: OrcaLinkState;
};

export type TodoPanelActions = {
  mutate(mutation: StoreMutation): void;
  sendTodo(request: OrcaSendTodoRequest): Promise<boolean>;
};

type Attributes = Readonly<Record<string, string>>;
type Child = Node | string;

const orcaMark = (mark: (typeof ORCA_ONLY_UI)[number]): string => mark;
const SEND_MARK = orcaMark("todo-send");

const LABELS = { title: "題", memo: "メモ", add: "追加", remove: "削除" } as const;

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

const todoForm = (actions: TodoPanelActions): HTMLFormElement => {
  const titleInput = make("input", { type: "text", name: "title", maxlength: String(FIELD_CHAR_LIMITS.title), autocomplete: "off" });
  const memoInput = make("textarea", { name: "memo", rows: "3", maxlength: String(FIELD_CHAR_LIMITS.memo) });
  const add = make("button", { type: "submit", name: "add" }, [LABELS.add]);
  const form = make("form", { class: "panel-form" }, [labeled(LABELS.title, titleInput), labeled(LABELS.memo, memoInput), add]);
  const sync = (): void => {
    add.toggleAttribute("disabled", titleInput.value.trim() === "");
  };
  titleInput.addEventListener("input", sync);
  new MutationObserver(sync).observe(titleInput, { attributes: true, attributeFilter: ["value"] });
  sync();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (title === "") return;
    actions.mutate({ op: "todo.add", title, memo: memoInput.value.trim() });
    titleInput.removeAttribute("value");
    memoInput.replaceChildren();
    form.reset();
    sync();
  });
  return form;
};

const sendButton = (item: TodoItem, actions: TodoPanelActions): HTMLButtonElement => {
  const element = make("button", { type: "button", class: "todo-send", [UI_ATTRIBUTE]: SEND_MARK }, [
    createIcon(document, "send"),
    UI_MESSAGES.todoSend,
  ]);
  element.addEventListener("click", () => {
    element.toggleAttribute("disabled", true);
    void actions.sendTodo({ todoId: item.id }).finally(() => element.toggleAttribute("disabled", false));
  });
  return element;
};

const todoRow = (item: TodoItem, link: OrcaLinkState, actions: TodoPanelActions): HTMLElement => {
  const done = make("input", { type: "checkbox", name: "done" });
  done.toggleAttribute("checked", item.done);
  done.addEventListener("change", () => actions.mutate({ op: "todo.toggle", id: item.id }));
  const remove = make("button", { type: "button", name: "delete", "aria-label": `${item.title}を${LABELS.remove}` }, [LABELS.remove]);
  remove.addEventListener("click", () => actions.mutate({ op: "todo.delete", id: item.id }));
  return make("li", { class: "todo-row", "data-todo-id": item.id, "data-done": String(item.done) }, [
    make("label", { class: "todo-main" }, [done, make("span", { class: "todo-title" }, [item.title])]),
    ...(item.memo === "" ? [] : [make("p", { class: "todo-memo" }, [item.memo])]),
    make("div", { class: "todo-actions" }, [
      ...(item.sentAt === null ? [] : [make("span", { class: "todo-sent" }, [UI_MESSAGES.todoSent])]),
      ...(link === "connected" ? [sendButton(item, actions)] : []),
      remove,
    ]),
  ]);
};

export const todoPanel = (view: TodoPanelView, actions: TodoPanelActions): readonly HTMLElement[] => [
  todoForm(actions),
  view.todos.length === 0
    ? make("p", { class: "panel-empty", role: "status" }, [UI_MESSAGES.todoEmpty])
    : make("ul", { class: "panel-list" }, view.todos.map((item) => todoRow(item, view.link, actions))),
];
