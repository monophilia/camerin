import { FIELD_CHAR_LIMITS, LAUNCHER_ITEMS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import type { OrcaChat } from "../../contract/types";
import { createIcon } from "./icons";

export type ChatBarView = {
  readonly connected: boolean;
  readonly chats: readonly OrcaChat[];
  readonly selectedChatId: string | null;
};

export type ChatBarActions = {
  onSend(chatId: string, text: string): Promise<boolean>;
  onOpenChat(): void;
};

type Attributes = Readonly<Record<string, string>>;

const IME_KEY_CODE = 229;

const LABELS = {
  bar: "Orca へのメッセージ",
  message: "メッセージ",
  destination: "送り先のチャット",
} as const;

const make = <K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attributes: Attributes = {},
  children: readonly Node[] = [],
): HTMLElementTagNameMap[K] => {
  const element = doc.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
};

const destinationOf = (view: ChatBarView): OrcaChat | null =>
  view.chats.find((chat) => chat.id === view.selectedChatId) ?? view.chats.find((chat) => chat.isHome) ?? view.chats[0] ?? null;

export const createChatBar = (root: HTMLElement, actions: ChatBarActions): { update(view: ChatBarView): void; height(): number } => {
  const doc = root.ownerDocument;
  const view: { current: ChatBarView } = { current: { connected: false, chats: [], selectedChatId: null } };
  const sending = { current: false };

  const target = make(doc, "button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.chatTarget });
  const input = make(doc, "input", {
    type: "text",
    [UI_ATTRIBUTE]: UI_MARKS.chatInput,
    maxlength: String(FIELD_CHAR_LIMITS.text),
    autocomplete: "off",
    "aria-label": LABELS.message,
  });
  const send = make(doc, "button", { type: "button", [UI_ATTRIBUTE]: UI_MARKS.chatSend, "aria-label": UI_MESSAGES.chatSend }, [
    createIcon(doc, "send"),
  ]);
  const bar = make(doc, "form", { [UI_ATTRIBUTE]: UI_MARKS.chatBar, "aria-label": LABELS.bar }, [target, input, send]);

  const sync = (): void => {
    const destination = destinationOf(view.current);
    const blocked = destination === null || sending.current;
    const title = destination?.title ?? LAUNCHER_ITEMS.chat.label;
    if (target.textContent !== title) target.replaceChildren(doc.createTextNode(title));
    target.setAttribute("aria-label", destination === null ? LABELS.destination : `${LABELS.destination}: ${title}`);
    target.setAttribute("data-chat-id", destination?.id ?? "");
    input.setAttribute("placeholder", destination === null ? UI_MESSAGES.chatNoDestination : UI_MESSAGES.chatPlaceholder);
    input.toggleAttribute("disabled", blocked);
    send.toggleAttribute("disabled", blocked);
  };

  const submit = async (): Promise<void> => {
    const destination = destinationOf(view.current);
    const text = input.value.trim();
    if (destination === null || sending.current || text === "" || text.length > FIELD_CHAR_LIMITS.text) return;
    const hadFocus = bar.contains(doc.activeElement);
    sending.current = true;
    sync();
    const sent = await actions.onSend(destination.id, text).catch(() => false);
    sending.current = false;
    if (sent) bar.reset();
    sync();
    if (hadFocus) input.focus();
  };

  bar.addEventListener("submit", (event) => event.preventDefault());
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === IME_KEY_CODE) return;
    event.preventDefault();
    void submit();
  });
  send.addEventListener("click", () => {
    void submit();
  });
  target.addEventListener("click", () => actions.onOpenChat());

  return {
    update(next: ChatBarView): void {
      view.current = next;
      if (!next.connected) {
        bar.remove();
        return;
      }
      sync();
      if (bar.parentElement === null) root.append(bar);
    },
    height(): number {
      return bar.isConnected ? bar.getBoundingClientRect().height : 0;
    },
  };
};
