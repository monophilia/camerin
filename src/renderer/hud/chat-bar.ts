import { FIELD_CHAR_LIMITS, LAUNCHER_ITEMS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import type { OrcaChat } from "../../contract/types";
import { CHAT_SENDING_ATTRIBUTE, CHAT_SETTLED_EVENT, bindChatSend } from "./chat-send";
import { createIcon } from "./icons";

export type ChatBarView = {
  readonly connected: boolean;
  readonly chats: readonly OrcaChat[];
  readonly selectedChatId: string | null;
  readonly sendingChatIds: ReadonlySet<string>;
};

export type ChatBarActions = {
  onSend(chatId: string, text: string): Promise<boolean>;
  onOpenChat(): void;
};

type Attributes = Readonly<Record<string, string>>;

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
  const view: { current: ChatBarView } = { current: { connected: false, chats: [], selectedChatId: null, sendingChatIds: new Set() } };
  const ownSending = { current: false };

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
    const sending = ownSending.current || (destination !== null && view.current.sendingChatIds.has(destination.id));
    const blocked = destination === null || sending;
    const title = destination?.title ?? LAUNCHER_ITEMS.chat.label;
    if (target.textContent !== title) target.replaceChildren(doc.createTextNode(title));
    target.setAttribute("aria-label", destination === null ? LABELS.destination : `${LABELS.destination}: ${title}`);
    target.setAttribute("data-chat-id", destination?.id ?? "");
    input.setAttribute("placeholder", destination === null ? UI_MESSAGES.chatNoDestination : UI_MESSAGES.chatPlaceholder);
    bar.toggleAttribute(CHAT_SENDING_ATTRIBUTE, sending);
    input.toggleAttribute("disabled", blocked);
    send.toggleAttribute("disabled", blocked);
  };

  bindChatSend({ form: bar, input, button: send }, (text) => {
    const destination = destinationOf(view.current);
    ownSending.current = true;
    return destination === null ? Promise.resolve(false) : actions.onSend(destination.id, text);
  });
  bar.addEventListener(CHAT_SETTLED_EVENT, () => {
    ownSending.current = false;
    sync();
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
