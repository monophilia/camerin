import { HUD_LAYOUT, LAUNCHER_ITEMS, PANE_TAB_IDS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../contract/types";
import type { PanelId } from "../../contract/types";
import { createIcon } from "./icons";
import { markedElement } from "./shell";

type Handlers = { onSelect(panel: PanelId): void; onToggle(): void };
type TabsView = { readonly tabs: readonly PanelId[]; readonly selected: PanelId | null; readonly locked: boolean };
type WorkspacePane = {
  readonly slot: HTMLElement;
  setTabs(view: TabsView): void;
  setBadge(count: number): void;
  setOpen(open: boolean): void;
};

const LOCKED_OPEN_TAB: PanelId = "settings";

const badgeText = (count: number): string => (count > HUD_LAYOUT.badge.maxCount ? HUD_LAYOUT.badge.overflowText : String(count));

const tabMark = (panel: PanelId): string => `${UI_MARKS.paneTabPrefix}${panel}`;

export const createWorkspacePane = (root: HTMLElement, handlers: Handlers): WorkspacePane => {
  const doc = root.ownerDocument;
  const unread = { current: 0 };

  const section = markedElement(doc, "section", UI_MARKS.workspacePane);
  section.setAttribute("id", UI_MARKS.workspacePane);
  section.setAttribute("aria-label", UI_MESSAGES.paneTabs);

  const tablist = markedElement(doc, "div", UI_MARKS.paneTabs);
  tablist.setAttribute("role", "tablist");
  tablist.setAttribute("aria-label", UI_MESSAGES.paneTabs);

  const slot = markedElement(doc, "div", UI_MARKS.paneSlot);
  slot.setAttribute("id", UI_MARKS.paneSlot);

  const toggle = markedElement(doc, "button", UI_MARKS.paneToggle);
  toggle.setAttribute("type", "button");
  toggle.setAttribute("aria-controls", UI_MARKS.workspacePane);
  toggle.addEventListener("click", () => handlers.onToggle());

  section.append(tablist, slot);
  root.append(section, toggle);

  const createTab = (panel: PanelId, view: TabsView): HTMLElement => {
    const tab = markedElement(doc, "button", tabMark(panel));
    tab.setAttribute("type", "button");
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", UI_MARKS.paneSlot);
    tab.setAttribute("aria-selected", String(panel === view.selected));
    tab.toggleAttribute("disabled", view.locked && panel !== LOCKED_OPEN_TAB);
    tab.append(doc.createTextNode(LAUNCHER_ITEMS[panel].label));
    tab.addEventListener("click", () => handlers.onSelect(panel));
    return tab;
  };

  const syncBadge = (): void => {
    const notices = tablist.querySelector(`[${UI_ATTRIBUTE}="${tabMark("notices")}"]`);
    if (notices === null) return;
    for (const badge of notices.querySelectorAll(`[${UI_ATTRIBUTE}="${UI_MARKS.badge}"]`)) badge.remove();
    const count = unread.current;
    notices.removeAttribute("aria-label");
    if (count < 1) return;
    const badge = markedElement(doc, "span", UI_MARKS.badge);
    badge.setAttribute("aria-hidden", "true");
    notices.append(badge);
    notices.setAttribute("aria-label", `${LAUNCHER_ITEMS.notices.label}（未読 ${badgeText(count)} 件）`);
  };

  const setOpen = (open: boolean): void => {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? UI_MESSAGES.paneCollapse : UI_MESSAGES.paneExpand);
    toggle.replaceChildren(createIcon(doc, open ? "pane-collapse" : "pane-expand"));
    section.toggleAttribute("hidden", !open);
    section.toggleAttribute("inert", !open);
  };
  setOpen(true);

  return {
    slot,
    setTabs(view: TabsView): void {
      tablist.replaceChildren(...PANE_TAB_IDS.filter((panel) => view.tabs.includes(panel)).map((panel) => createTab(panel, view)));
      syncBadge();
    },
    setBadge(count: number): void {
      unread.current = count;
      syncBadge();
    },
    setOpen,
  };
};
