import { LAUNCHER_ITEMS, UI_ATTRIBUTE, UI_MARKS } from "../../contract/types";
import type { PanelId } from "../../contract/types";

const CLOCK_REFRESH_MS = 5000;
const WEEKDAYS = "日月火水木金土";
const CLOSE_LABEL = "閉じる";

const pad2 = (value: number): string => String(value).padStart(2, "0");

const timeText = (now: Date): string => `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;

const dateText = (now: Date): string =>
  `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${WEEKDAYS.charAt(now.getDay())}）`;

const markedElement = (doc: Document, tag: string, mark: string): HTMLElement => {
  const element = doc.createElement(tag);
  element.setAttribute(UI_ATTRIBUTE, mark);
  return element;
};

const setText = (element: HTMLElement, text: string): void => {
  if (element.textContent !== text) element.replaceChildren(element.ownerDocument.createTextNode(text));
};

type OpenedPanel = { readonly panel: PanelId; readonly frame: HTMLElement; readonly backdrop: HTMLElement };

export const createHudShell = (root: HTMLElement, clock: () => Date) => {
  const doc = root.ownerDocument;
  const opened: { current: OpenedPanel | null } = { current: null };
  const closedListeners: (() => void)[] = [];

  const clockBox = doc.createElement("div");
  clockBox.classList.add("hud-clock");
  const clockElement = markedElement(doc, "div", UI_MARKS.clock);
  const dateElement = markedElement(doc, "div", UI_MARKS.date);
  clockBox.append(clockElement, dateElement);

  const bubble = markedElement(doc, "div", UI_MARKS.bubble);
  bubble.setAttribute("role", "status");
  bubble.setAttribute("data-speaking", "false");

  const topHud = doc.createElement("div");
  topHud.classList.add("top-hud");
  topHud.append(clockBox, bubble);

  const tick = (): void => {
    const now = clock();
    setText(clockElement, timeText(now));
    setText(dateElement, dateText(now));
  };

  const removeOpened = (current: OpenedPanel): void => {
    current.frame.remove();
    current.backdrop.remove();
  };

  const closePanel = (): void => {
    const current = opened.current;
    if (current === null) return;
    removeOpened(current);
    opened.current = null;
    for (const listener of closedListeners) listener();
  };

  const createFrame = (panel: PanelId, content: readonly HTMLElement[]): HTMLElement => {
    const { title } = LAUNCHER_ITEMS[panel];
    const frame = markedElement(doc, "section", UI_MARKS.panel);
    frame.setAttribute("role", "dialog");
    frame.setAttribute("aria-label", title);

    const heading = doc.createElement("h2");
    heading.append(doc.createTextNode(title));
    const closeButton = markedElement(doc, "button", UI_MARKS.panelClose);
    closeButton.setAttribute("type", "button");
    closeButton.setAttribute("aria-label", CLOSE_LABEL);
    closeButton.append(doc.createTextNode("×"));
    closeButton.addEventListener("click", closePanel);
    const header = doc.createElement("header");
    header.classList.add("panel-header");
    header.append(heading, closeButton);

    const body = doc.createElement("div");
    body.classList.add("panel-body");
    body.append(...content);

    frame.append(header, body);
    return frame;
  };

  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.isComposing) closePanel();
  });
  setInterval(tick, CLOCK_REFRESH_MS);
  root.append(topHud);
  tick();

  return {
    tick,
    setBubble(text: string, speaking: boolean): void {
      setText(bubble, text);
      bubble.setAttribute("data-speaking", String(speaking));
    },
    openPanel(panel: PanelId, content: readonly HTMLElement[]): void {
      if (opened.current !== null) removeOpened(opened.current);
      const frame = createFrame(panel, content);
      const backdrop = markedElement(doc, "div", UI_MARKS.panelBackdrop);
      backdrop.setAttribute("aria-hidden", "true");
      backdrop.addEventListener("click", closePanel);
      root.append(backdrop, frame);
      opened.current = { panel, frame, backdrop };
    },
    closePanel,
    openedPanel(): PanelId | null {
      return opened.current?.panel ?? null;
    },
    onPanelClosed(listener: () => void): void {
      closedListeners.push(listener);
    },
  };
};
