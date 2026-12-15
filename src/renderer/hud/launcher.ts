import { LAUNCHER_ITEMS, PANEL_IDS, UI_ATTRIBUTE, UI_MARKS } from "../../contract/types";
import type { OrcaLinkState, PanelId } from "../../contract/types";

const MENU_LABEL = "メニュー";
const HIDE_LABEL = "閉じる";

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const itemMark = (panel: PanelId): string => `${UI_MARKS.launcherItemPrefix}${panel}`;

export const createLauncher = (
  root: HTMLElement,
  handlers: { onSelect(panel: PanelId): void; onHide(): void },
) => {
  const doc = root.ownerDocument;
  const counts = new Map<PanelId, number>();

  const button = (mark: string, label: string): HTMLElement => {
    const element = doc.createElement("button");
    element.setAttribute("type", "button");
    element.setAttribute(UI_ATTRIBUTE, mark);
    element.append(doc.createTextNode(label));
    return element;
  };

  const createItem = (panel: PanelId): HTMLElement => {
    const item = button(itemMark(panel), LAUNCHER_ITEMS[panel].label);
    item.classList.add("launcher-item");
    item.addEventListener("click", () => handlers.onSelect(panel));
    return item;
  };

  const createHideItem = (): HTMLElement => {
    const item = button(UI_MARKS.launcherHide, HIDE_LABEL);
    item.classList.add("launcher-item", "launcher-hide");
    item.addEventListener("click", () => handlers.onHide());
    return item;
  };

  const container = doc.createElement("nav");
  container.classList.add("launcher");
  container.setAttribute("aria-label", MENU_LABEL);

  const handle = button(UI_MARKS.launcherHandle, "☰");
  handle.setAttribute("aria-label", MENU_LABEL);
  handle.setAttribute("aria-expanded", "false");

  const items = doc.createElement("div");
  items.classList.add("launcher-items");
  items.toggleAttribute("inert", true);

  handle.addEventListener("click", () => {
    const expanded = handle.getAttribute("aria-expanded") === "true";
    handle.setAttribute("aria-expanded", String(!expanded));
    items.toggleAttribute("inert", expanded);
  });

  const syncBadge = (panel: PanelId): void => {
    const item = items.querySelector(selectorOf(itemMark(panel)));
    if (item === null) return;
    item.querySelector(selectorOf(UI_MARKS.badge))?.remove();
    const count = counts.get(panel) ?? 0;
    if (count <= 0) return;
    const badge = doc.createElement("span");
    badge.setAttribute(UI_ATTRIBUTE, UI_MARKS.badge);
    badge.append(doc.createTextNode(String(count)));
    item.append(badge);
  };

  const renderItems = (link: OrcaLinkState): void => {
    const shown = PANEL_IDS.filter((panel) => LAUNCHER_ITEMS[panel].group !== "orca" || link === "connected");
    items.replaceChildren(...shown.map(createItem), createHideItem());
    for (const panel of shown) syncBadge(panel);
  };

  renderItems("disconnected");
  container.append(handle, items);
  root.append(container);

  return {
    setLink(state: OrcaLinkState): void {
      renderItems(state);
    },
    setBadge(panel: PanelId, count: number): void {
      counts.set(panel, count);
      syncBadge(panel);
    },
  };
};
