import { FIELD_CHAR_LIMITS, OPEN_ITEM_STATUSES, UI_ATTRIBUTE, UI_MESSAGES } from "../../contract/types";
import type { ORCA_ONLY_UI, OrcaData, OrcaItem, OrcaLinkState, OrcaQuestion, OrcaQuestionOption } from "../../contract/types";

type Attributes = Readonly<Record<string, string>>;
type Child = Node | string;
type Actions = {
  answer(questionId: string, selected: readonly number[], freeText: string | null): Promise<boolean>;
  openOrca(): void;
  readonly canOpenOrca: boolean;
  onHeight?: (px: number) => void;
};
type OpenStatus = (typeof OPEN_ITEM_STATUSES)[number];
type Header = { readonly signature: string; readonly element: HTMLElement };
type Card = { readonly element: HTMLElement; readonly header: Header | null; readonly buttons: readonly HTMLButtonElement[] };
type Wanted = { readonly key: string; readonly card: Card; readonly attention: boolean };

const orcaMark = (mark: (typeof ORCA_ONLY_UI)[number]): string => mark;
const ITEM_STACK = orcaMark("item-stack");
const QUESTION_CARD = orcaMark("question-card");
const OPEN_BUTTON = orcaMark("orca-open-button");

const STACK_TOGGLE = orcaMark("item-stack-toggle");
const STACK_LIST_ID = "item-stack-list";

const LABELS = {
  stack: "Orca の item",
  answer: "回答",
  answered: "回答済み",
  freeText: "自由入力",
  recommended: "推奨",
  expand: "開く",
  collapse: "畳む",
  more: "続きを読む",
  less: "折りたたむ",
} as const;

const LONG_QUESTION = { chars: 120, lines: 3 } as const;

const chipLabel = (attention: number, total: number): string => (attention > 0 ? `要確認 ${attention} 件` : `${LABELS.stack} ${total} 件`);

const STATUS_LABELS: Readonly<Record<OpenStatus, string>> = {
  "needs-you": "要確認",
  "in-progress": "進行中",
  waiting: "待ち",
  planned: "予定",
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

const isLongQuestion = (text: string): boolean => text.length > LONG_QUESTION.chars || text.split("\n").length > LONG_QUESTION.lines;

const moreButton = (holder: HTMLElement): HTMLButtonElement => {
  const button = make("button", { type: "button", class: "question-more", "aria-expanded": "false" }, [LABELS.more]);
  button.addEventListener("click", () => {
    const opened = button.getAttribute("aria-expanded") !== "true";
    button.setAttribute("aria-expanded", String(opened));
    holder.setAttribute("data-clamped", String(!opened));
    button.replaceChildren(opened ? LABELS.less : LABELS.more);
  });
  return button;
};

const questionText = (tag: "p" | "legend", text: string): readonly HTMLElement[] => {
  const holder = make(tag, { class: "question-text" }, [make("span", { class: "question-body" }, [text])]);
  if (!isLongQuestion(text)) return [holder];
  holder.setAttribute("data-clamped", "true");
  return [holder, moreButton(holder)];
};

const answeredBlock = (question: OrcaQuestion): HTMLElement =>
  make("div", { class: "question", "data-question-id": question.id, "data-answered": "true" }, [
    ...questionText("p", question.text),
    make("p", { class: "question-answered", role: "status" }, [LABELS.answered]),
  ]);

const optionLabel = (option: OrcaQuestionOption, recommended: boolean, input: HTMLInputElement): HTMLElement =>
  make("label", { class: "question-option", "data-recommended": String(recommended) }, [
    input,
    make("span", { class: "option-label" }, [option.label]),
    ...(recommended ? [make("span", { class: "option-recommended" }, [LABELS.recommended])] : []),
    ...(option.detail === null ? [] : [make("span", { class: "option-detail" }, [option.detail])]),
  ]);

const questionBlock = (question: OrcaQuestion, actions: Actions, onAnswered: () => void): HTMLElement => {
  if (question.answered) return answeredBlock(question);
  const choices = question.options.map((option, index) => {
    const input = make("input", { type: question.multi ? "checkbox" : "radio", name: "option", value: String(index) });
    return { input, label: optionLabel(option, question.recommended === index, input) };
  });
  const freeInput = question.allowFreeText
    ? make("input", { type: "text", name: "free-text", maxlength: String(FIELD_CHAR_LIMITS.freeText), autocomplete: "off", "aria-label": LABELS.freeText })
    : null;
  const submit = make("button", { type: "submit", name: "answer" }, [LABELS.answer]);
  const form = make("form", { class: "question", "data-question-id": question.id, "data-answered": "false" }, [
    make("fieldset", {}, [
      ...questionText("legend", question.text),
      ...choices.map(({ label }) => label),
      ...(freeInput === null ? [] : [freeInput]),
    ]),
    submit,
  ]);
  const answer = async (selected: readonly number[], text: string): Promise<void> => {
    submit.toggleAttribute("disabled", true);
    const accepted = await actions.answer(question.id, selected, text === "" ? null : text).catch(() => false);
    if (!accepted) {
      submit.toggleAttribute("disabled", false);
      return;
    }
    form.replaceWith(answeredBlock(question));
    onAnswered();
  };
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const selected = choices.flatMap(({ input }, index) => (input.checked ? [index] : []));
    const text = freeInput === null ? "" : freeInput.value.trim();
    if (submit.disabled || (selected.length === 0 && text === "") || text.length > FIELD_CHAR_LIMITS.freeText) return;
    void answer(selected, text);
  });
  return form;
};

const openButton = (actions: Actions): readonly HTMLButtonElement[] => {
  if (!actions.canOpenOrca) return [];
  const element = make("button", { type: "button", [UI_ATTRIBUTE]: OPEN_BUTTON, class: "orca-open" }, [UI_MESSAGES.openOrca]);
  element.addEventListener("click", () => actions.openOrca());
  return [element];
};

const itemHeader = (item: OrcaItem, status: OpenStatus): Header => ({
  signature: JSON.stringify([status, item.title]),
  element: make("header", { class: "card-header" }, [
    make("span", { class: "card-status" }, [STATUS_LABELS[status]]),
    make("h3", { class: "card-title" }, [item.title]),
  ]),
});

const setMark = (element: HTMLElement, mark: string | null): void => {
  if (mark === null) return element.removeAttribute(UI_ATTRIBUTE);
  element.setAttribute(UI_ATTRIBUTE, mark);
};

const syncChildren = (parent: HTMLElement, wanted: readonly HTMLElement[]): void => {
  const keep = new Set<Element>(wanted);
  for (const child of Array.from(parent.children)) if (!keep.has(child)) child.remove();
  for (const [index, element] of wanted.entries()) {
    if (parent.children[index] !== element) parent.insertBefore(element, parent.children[index] ?? null);
  }
};

export const createItemStack = (root: HTMLElement, actions: Actions): { render(orca: OrcaData, link: OrcaLinkState): void } => {
  const toggleLabel = make("span", { class: "stack-toggle-label" });
  const toggleAction = make("span", { class: "stack-toggle-action" });
  const toggle = make("button", { type: "button", [UI_ATTRIBUTE]: STACK_TOGGLE, class: "stack-toggle", "aria-controls": STACK_LIST_ID }, [
    toggleLabel,
    toggleAction,
  ]);
  const list = make("div", { class: "stack-list", id: STACK_LIST_ID });
  const stack = make("section", { [UI_ATTRIBUTE]: ITEM_STACK, "aria-label": LABELS.stack }, [toggle, list]);
  const cards = new Map<string, Card>();
  const blocks = new Map<string, HTMLElement>();
  const reported = { current: 0 };
  const expandedRef = { current: false };

  const notifyHeight = (): void => {
    if (actions.onHeight === undefined) return;
    const height = stack.isConnected ? stack.getBoundingClientRect().height : 0;
    if (height === reported.current) return;
    reported.current = height;
    actions.onHeight(height);
  };
  const observer = actions.onHeight === undefined || typeof ResizeObserver === "undefined" ? null : new ResizeObserver(notifyHeight);
  observer?.observe(stack);

  const blockFor = (question: OrcaQuestion, used: Set<string>): HTMLElement => {
    const key = JSON.stringify([question.id, question.askedAt, question.answered]);
    used.add(key);
    const cached = blocks.get(key);
    if (cached !== undefined) return cached;
    const element = questionBlock(question, actions, () => {
      blocks.delete(key);
    });
    blocks.set(key, element);
    return element;
  };

  const newCard = (kind: "item" | "question", header: Header | null): Card => ({
    element: make("article", { class: "stack-card", "data-card": kind }),
    header,
    buttons: openButton(actions),
  });

  const itemCardFor = (
    previous: Card | undefined,
    item: OrcaItem,
    status: OpenStatus,
    own: readonly OrcaQuestion[],
    used: Set<string>,
  ): Card => {
    const base = previous ?? newCard("item", null);
    const header = base.header?.signature === JSON.stringify([status, item.title]) ? base.header : itemHeader(item, status);
    base.element.setAttribute("data-status", status);
    setMark(base.element, own.length === 0 ? null : QUESTION_CARD);
    syncChildren(base.element, [header.element, ...own.map((question) => blockFor(question, used)), ...base.buttons]);
    return { ...base, header };
  };

  const questionCardFor = (previous: Card | undefined, question: OrcaQuestion, used: Set<string>): Card => {
    const base = previous ?? newCard("question", null);
    setMark(base.element, QUESTION_CARD);
    syncChildren(base.element, [blockFor(question, used), ...base.buttons]);
    return base;
  };

  const wantedCards = (orca: OrcaData, used: Set<string>): readonly Wanted[] => {
    const openItems = OPEN_ITEM_STATUSES.flatMap((status) =>
      orca.items.filter((item) => item.status === status).map((item) => ({ item, status })),
    );
    const openNumbers = new Set(openItems.map(({ item }) => item.number));
    const orphans = orca.questions.filter((question) => question.itemNumber === null || !openNumbers.has(question.itemNumber));
    return [
      ...orphans.map((question): Wanted => {
        const key = `question:${question.id}`;
        return { key, card: questionCardFor(cards.get(key), question, used), attention: !question.answered };
      }),
      ...openItems.map(({ item, status }): Wanted => {
        const key = `item:${item.number}`;
        const own = orca.questions.filter((question) => question.itemNumber === item.number);
        const attention = status === "needs-you" || own.some((question) => !question.answered);
        return { key, card: itemCardFor(cards.get(key), item, status, own, used), attention };
      }),
    ];
  };

  const reconcile = (orca: OrcaData): readonly Wanted[] => {
    const used = new Set<string>();
    const wanted = wantedCards(orca, used);
    const keys = new Set(wanted.map(({ key }) => key));
    for (const key of cards.keys()) if (!keys.has(key)) cards.delete(key);
    for (const { key, card } of wanted) cards.set(key, card);
    for (const key of blocks.keys()) if (!used.has(key)) blocks.delete(key);
    syncChildren(list, wanted.map(({ card }) => card.element));
    return wanted;
  };

  const setExpanded = (expanded: boolean): void => {
    expandedRef.current = expanded;
    toggle.setAttribute("aria-expanded", String(expanded));
    toggleAction.replaceChildren(expanded ? LABELS.collapse : LABELS.expand);
    list.toggleAttribute("hidden", !expanded);
    notifyHeight();
  };

  const syncToggle = (wanted: readonly Wanted[]): void => {
    const attention = wanted.filter((entry) => entry.attention).length;
    toggle.setAttribute("data-attention", String(attention > 0));
    toggleLabel.replaceChildren(chipLabel(attention, wanted.length));
  };

  const detach = (): void => {
    stack.remove();
    setExpanded(false);
  };

  toggle.addEventListener("click", () => setExpanded(!expandedRef.current));
  root.ownerDocument.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || event.isComposing || !expandedRef.current) return;
    const focusInside = list.contains(root.ownerDocument.activeElement);
    setExpanded(false);
    if (focusInside) toggle.focus();
  });
  setExpanded(false);

  return {
    render(orca: OrcaData, link: OrcaLinkState): void {
      if (link === "disconnected") {
        cards.clear();
        blocks.clear();
        list.replaceChildren();
        detach();
        return;
      }
      const wanted = reconcile(orca);
      if (wanted.length === 0) {
        detach();
        return;
      }
      syncToggle(wanted);
      if (stack.parentElement === null) root.append(stack);
      notifyHeight();
    },
  };
};
