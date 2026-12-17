import { FIELD_CHAR_LIMITS, UI_ATTRIBUTE } from "../../contract/types";

export const CHAT_SENDING_ATTRIBUTE = "data-sending";
export const CHAT_SETTLED_EVENT = "chat-send-settled";

const IME_KEY_CODE = 229;

const focusTarget = (input: HTMLInputElement): HTMLElement | null => {
  const mark = input.getAttribute(UI_ATTRIBUTE);
  if (input.isConnected || mark === null) return input;
  return input.ownerDocument.querySelector<HTMLElement>(`[${UI_ATTRIBUTE}="${mark}"]`);
};

export type ChatSendParts = {
  readonly form: HTMLFormElement;
  readonly input: HTMLInputElement;
  readonly button: HTMLButtonElement;
};

export const bindChatSend = (parts: ChatSendParts, send: (text: string) => Promise<boolean>): void => {
  const { form, input, button } = parts;

  const submit = async (): Promise<void> => {
    const text = input.value.trim();
    if (form.hasAttribute(CHAT_SENDING_ATTRIBUTE) || text === "" || text.length > FIELD_CHAR_LIMITS.text) return;
    const hadFocus = form.contains(form.ownerDocument.activeElement);
    form.setAttribute(CHAT_SENDING_ATTRIBUTE, "true");
    input.toggleAttribute("disabled", true);
    button.toggleAttribute("disabled", true);
    const sent = await send(text).catch(() => false);
    form.removeAttribute(CHAT_SENDING_ATTRIBUTE);
    input.toggleAttribute("disabled", false);
    button.toggleAttribute("disabled", false);
    if (sent) form.reset();
    form.dispatchEvent(new Event(CHAT_SETTLED_EVENT));
    if (hadFocus) focusTarget(input)?.focus();
  };

  form.addEventListener("submit", (event) => event.preventDefault());
  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === IME_KEY_CODE) return;
    event.preventDefault();
    void submit();
  });
  button.addEventListener("click", () => {
    void submit();
  });
};
