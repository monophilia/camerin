import { FIELD_CHAR_LIMITS, OPEN_ITEM_STATUSES, UI_ATTRIBUTE, UI_MESSAGES } from "../../contract/types";
import type { ORCA_ONLY_UI, OrcaData, OrcaItem, OrcaLinkState, OrcaQuestion, OrcaQuestionOption } from "../../contract/types";

type Attributes = Readonly<Record<string, string>>;
type Child = Node | string;
type Actions = {
  answer(questionId: string, selected: readonly number[], freeText: string | null): void;
  openOrca(): void;
};
type OpenStatus = (typeof OPEN_ITEM_STATUSES)[number];
type WantedCard = { readonly key: string; readonly signature: string; build(): HTMLElement };

const orcaMark = (mark: (typeof ORCA_ONLY_UI)[number]): string => mark;
const ITEM_STACK = orcaMark("item-stack");
const QUESTION_CARD = orcaMark("question-card");
const OPEN_BUTTON = orcaMark("orca-open-button");

const LABELS = {
  stack: "Orca の item",
  answer: "回答",
  answered: "回答済み",
  freeText: "自由入力",
  recommended: "推奨",
} as const;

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

const answeredBlock = (question: OrcaQuestion): HTMLElement =>
  make("div", { class: "question", "data-question-id": question.id, "data-answered": "true" }, [
    make("p", { class: "question-text" }, [question.text]),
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
  const form = make("form", { class: "question", "data-question-id": question.id, "data-answered": "false" }, [
    make("fieldset", {}, [
      make("legend", { class: "question-text" }, [question.text]),
      ...choices.map(({ label }) => label),
      ...(freeInput === null ? [] : [freeInput]),
    ]),
    make("button", { type: "submit", name: "answer" }, [LABELS.answer]),
  ]);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const selected = choices.flatMap(({ input }, index) => (input.checked ? [index] : []));
    const text = freeInput === null ? "" : freeInput.value.trim();
    if ((selected.length === 0 && text === "") || text.length > FIELD_CHAR_LIMITS.freeText) return;
    actions.answer(question.id, selected, text === "" ? null : text);
    form.replaceWith(answeredBlock(question));
    onAnswered();
  });
  return form;
};

const openButton = (actions: Actions): HTMLButtonElement => {
  const element = make("button", { type: "button", [UI_ATTRIBUTE]: OPEN_BUTTON, class: "orca-open" }, [UI_MESSAGES.openOrca]);
  element.addEventListener("click", () => actions.openOrca());
  return element;
};

const itemCard = (
  item: OrcaItem,
  status: OpenStatus,
  questions: readonly OrcaQuestion[],
  actions: Actions,
  onAnswered: () => void,
): HTMLElement => {
  const marks: Attributes = questions.length === 0 ? {} : { [UI_ATTRIBUTE]: QUESTION_CARD };
  return make("article", { class: "stack-card", "data-card": "item", "data-status": status, ...marks }, [
    make("header", { class: "card-header" }, [
      make("span", { class: "card-status" }, [STATUS_LABELS[status]]),
      make("h3", { class: "card-title" }, [item.title]),
    ]),
    ...questions.map((question) => questionBlock(question, actions, onAnswered)),
    openButton(actions),
  ]);
};

const questionCard = (question: OrcaQuestion, actions: Actions, onAnswered: () => void): HTMLElement =>
  make("article", { class: "stack-card", "data-card": "question", [UI_ATTRIBUTE]: QUESTION_CARD }, [
    questionBlock(question, actions, onAnswered),
    openButton(actions),
  ]);

export const createItemStack = (root: HTMLElement, actions: Actions): { render(orca: OrcaData, link: OrcaLinkState): void } => {
  const stack = make("section", { [UI_ATTRIBUTE]: ITEM_STACK, "aria-label": LABELS.stack });
  const cards = new Map<string, { readonly signature: string; readonly element: HTMLElement }>();

  const wantedCards = (orca: OrcaData): readonly WantedCard[] => {
    const openItems = OPEN_ITEM_STATUSES.flatMap((status) =>
      orca.items.filter((item) => item.status === status).map((item) => ({ item, status })),
    );
    const openNumbers = new Set(openItems.map(({ item }) => item.number));
    const orphans = orca.questions.filter((question) => question.itemNumber === null || !openNumbers.has(question.itemNumber));
    const forget = (key: string) => () => {
      cards.delete(key);
    };
    return [
      ...orphans.map((question) => {
        const key = `question:${question.id}`;
        return { key, signature: JSON.stringify(question), build: () => questionCard(question, actions, forget(key)) };
      }),
      ...openItems.map(({ item, status }) => {
        const key = `item:${item.number}`;
        const own = orca.questions.filter((question) => question.itemNumber === item.number);
        return { key, signature: JSON.stringify([item, own]), build: () => itemCard(item, status, own, actions, forget(key)) };
      }),
    ];
  };

  const reconcile = (wanted: readonly WantedCard[]): void => {
    const elements = wanted.map(({ key, signature, build }) => {
      const cached = cards.get(key);
      if (cached?.signature === signature) return cached.element;
      const element = build();
      cards.set(key, { signature, element });
      return element;
    });
    const keys = new Set(wanted.map((card) => card.key));
    for (const key of cards.keys()) if (!keys.has(key)) cards.delete(key);
    for (const [index, element] of elements.entries()) {
      if (stack.children[index] !== element) stack.insertBefore(element, stack.children[index] ?? null);
    }
    while (stack.children.length > elements.length) stack.lastElementChild?.remove();
  };

  return {
    render(orca: OrcaData, link: OrcaLinkState): void {
      if (link === "disconnected") {
        cards.clear();
        stack.replaceChildren();
        stack.remove();
        return;
      }
      if (stack.parentElement === null) root.append(stack);
      reconcile(wantedCards(orca));
    },
  };
};
