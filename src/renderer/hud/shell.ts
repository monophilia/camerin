import { HUD_LAYOUT, LAUNCHER_ITEMS, LIST_PANEL_IDS, SPLIT_PANEL_IDS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import type { PanelId } from "../../contract/types";
import { createIcon } from "./icons";

const CLOCK_REFRESH_MS = 5000;
const WEEKDAYS = "日月火水木金土";
const CLOSE_LABEL = "閉じる";

const pad2 = (value: number): string => String(value).padStart(2, "0");

const timeText = (now: Date): string => `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;

const weekdayText = (now: Date): string => `（${WEEKDAYS.charAt(now.getDay())}）`;

const longDateText = (now: Date): string => `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日${weekdayText(now)}`;

const shortDateText = (now: Date): string => `${now.getMonth() + 1}/${now.getDate()}${weekdayText(now)}`;

const dateText = (now: Date, width: number): string => (width < HUD_LAYOUT.narrowBelowPx ? shortDateText(now) : longDateText(now));

export const markedElement = (doc: Document, tag: string, mark: string): HTMLElement => {
  const element = doc.createElement(tag);
  element.setAttribute(UI_ATTRIBUTE, mark);
  return element;
};

const classedElement = (doc: Document, className: string): HTMLElement => {
  const element = doc.createElement("div");
  element.classList.add(className);
  return element;
};

const setText = (element: HTMLElement, text: string): void => {
  if (element.textContent !== text) element.replaceChildren(element.ownerDocument.createTextNode(text));
};

const isListedIn = (ids: readonly PanelId[], panel: PanelId): boolean => ids.includes(panel);

type OpenedPanel = { readonly panel: PanelId; readonly frame: HTMLElement; readonly backdrop: HTMLElement | null };

export const createHudShell = (root: HTMLElement, clock: () => Date) => {
  const doc = root.ownerDocument;
  const opened: { current: OpenedPanel | null } = { current: null };
  const width: { current: number } = { current: HUD_LAYOUT.narrowBelowPx };
  const closedListeners: (() => void)[] = [];
  const todoListeners: (() => void)[] = [];
  const voiceListeners: (() => void)[] = [];

  const clockElement = markedElement(doc, "div", UI_MARKS.clock);
  const dateElement = markedElement(doc, "div", UI_MARKS.date);
  const clockPill = classedElement(doc, "clock-pill");
  clockPill.append(clockElement, dateElement);

  const todoButton = markedElement(doc, "button", UI_MARKS.todoButton);
  todoButton.setAttribute("type", "button");
  todoButton.setAttribute("aria-label", UI_MESSAGES.todoButton);
  todoButton.setAttribute("aria-pressed", "false");
  todoButton.append(createIcon(doc, "todo"));
  todoButton.addEventListener("click", () => {
    for (const listener of todoListeners) listener();
  });

  const voiceButton = markedElement(doc, "button", UI_MARKS.voiceToggle);
  voiceButton.setAttribute("type", "button");
  voiceButton.addEventListener("click", () => {
    for (const listener of voiceListeners) listener();
  });

  const setVoiceEnabled = (enabled: boolean): void => {
    voiceButton.setAttribute("aria-pressed", String(enabled));
    voiceButton.setAttribute("aria-label", enabled ? UI_MESSAGES.voiceToggleOn : UI_MESSAGES.voiceToggleOff);
    voiceButton.replaceChildren(createIcon(doc, enabled ? "voice-on" : "voice-off"));
  };
  setVoiceEnabled(true);

  const weatherSlot = classedElement(doc, "weather-slot");

  const topBar = markedElement(doc, "div", UI_MARKS.topBar);
  topBar.append(clockPill, todoButton, voiceButton, weatherSlot);

  const bubble = markedElement(doc, "div", UI_MARKS.bubble);
  bubble.setAttribute("role", "status");
  bubble.setAttribute("data-speaking", "false");

  const tick = (): void => {
    const now = clock();
    setText(clockElement, timeText(now));
    setText(dateElement, dateText(now, width.current));
  };

  const syncTodoPressed = (): void => {
    todoButton.setAttribute("aria-pressed", String(opened.current?.panel === "todo"));
  };

  const removeOpened = (current: OpenedPanel): void => {
    current.frame.remove();
    current.backdrop?.remove();
  };

  const closePanel = (): void => {
    const current = opened.current;
    if (current === null) return;
    removeOpened(current);
    opened.current = null;
    syncTodoPressed();
    for (const listener of closedListeners) listener();
  };

  const titleHeading = (title: string): HTMLElement => {
    const heading = doc.createElement("h2");
    heading.append(doc.createTextNode(title));
    return heading;
  };

  const createFrame = (panel: PanelId, content: readonly HTMLElement[], custom: HTMLElement | null, docked: boolean): HTMLElement => {
    const { title } = LAUNCHER_ITEMS[panel];
    const frame = markedElement(doc, "section", UI_MARKS.panel);
    frame.setAttribute("role", docked ? "region" : "dialog");
    if (docked) frame.setAttribute("data-docked", "true");
    frame.setAttribute("aria-label", title);
    frame.setAttribute("data-panel", panel);
    if (isListedIn(LIST_PANEL_IDS, panel)) frame.setAttribute("data-list", "true");
    if (isListedIn(SPLIT_PANEL_IDS, panel)) frame.setAttribute("data-split", "true");

    const heading = custom ?? titleHeading(title);
    const closeButton = markedElement(doc, "button", UI_MARKS.panelClose);
    closeButton.setAttribute("type", "button");
    closeButton.setAttribute("aria-label", CLOSE_LABEL);
    closeButton.append(doc.createTextNode("×"));
    closeButton.addEventListener("click", closePanel);
    const header = doc.createElement("header");
    header.classList.add("panel-header");
    header.append(heading, ...(docked ? [] : [closeButton]));

    const body = doc.createElement("div");
    body.classList.add("panel-body");
    body.append(...content);

    frame.append(header, body);
    return frame;
  };

  const createBackdrop = (): HTMLElement => {
    const backdrop = markedElement(doc, "div", UI_MARKS.panelBackdrop);
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.addEventListener("click", closePanel);
    return backdrop;
  };

  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.isComposing && opened.current?.backdrop !== null) closePanel();
  });
  setInterval(tick, CLOCK_REFRESH_MS);
  root.append(topBar, bubble);
  tick();

  return {
    tick,
    weatherSlot,
    setWidth(next: number): void {
      width.current = next;
      tick();
    },
    onTodoToggle(listener: () => void): void {
      todoListeners.push(listener);
    },
    onVoiceToggle(listener: () => void): void {
      voiceListeners.push(listener);
    },
    setVoiceEnabled,
    setBubble(text: string, speaking: boolean): void {
      setText(bubble, text);
      bubble.setAttribute("data-speaking", String(speaking));
    },
    openPanel(panel: PanelId, content: readonly HTMLElement[], heading: HTMLElement | null = null, dock: HTMLElement | null = null): void {
      if (opened.current !== null) removeOpened(opened.current);
      const frame = createFrame(panel, content, heading, dock !== null);
      const backdrop = dock === null ? createBackdrop() : null;
      root.append(...(backdrop === null ? [] : [backdrop, frame]));
      dock?.replaceChildren(frame);
      opened.current = { panel, frame, backdrop };
      syncTodoPressed();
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
