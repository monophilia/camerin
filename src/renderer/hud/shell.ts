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

export const createHudShell = (root: HTMLElement, clock: () => Date) => {
  const doc = root.ownerDocument;
  const opened: { current: { readonly panel: PanelId; readonly frame: HTMLElement } | null } = { current: null };
  const closedListeners: (() => void)[] = [];

  const clockBox = doc.createElement("div");
  clockBox.classList.add("hud-clock");
  const clockElement = markedElement(doc, "div", UI_MARKS.clock);
  const dateElement = markedElement(doc, "div", UI_MARKS.date);
  clockBox.append(clockElement, dateElement);

  const bubble = markedElement(doc, "div", UI_MARKS.bubble);
  bubble.setAttribute("role", "status");
  bubble.setAttribute("data-speaking", "false");

  const tick = (): void => {
    const now = clock();
    setText(clockElement, timeText(now));
    setText(dateElement, dateText(now));
  };

  const closePanel = (): void => {
    const current = opened.current;
    if (current === null) return;
    current.frame.remove();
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
    if (event.key === "Escape") closePanel();
  });
  setInterval(tick, CLOCK_REFRESH_MS);
  root.append(clockBox, bubble);
  tick();

  return {
    tick,
    setBubble(text: string, speaking: boolean): void {
      setText(bubble, text);
      bubble.setAttribute("data-speaking", String(speaking));
    },
    openPanel(panel: PanelId, content: readonly HTMLElement[]): void {
      opened.current?.frame.remove();
      const frame = createFrame(panel, content);
      root.append(frame);
      opened.current = { panel, frame };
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
