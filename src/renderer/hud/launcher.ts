import { HUD_LAYOUT, LAUNCHER_ITEMS, LAUNCHER_PANEL_IDS, LAUNCHER_SECTIONS, PANEL_GROUPS, UI_ATTRIBUTE, UI_MARKS } from "../../contract/types";
import type { OrcaLinkState, PanelGroup, PanelId } from "../../contract/types";
import { createIcon } from "./icons";

type Attributes = Readonly<Record<string, string>>;
type Handlers = { onSelect(panel: PanelId): void; onOpen(): void };

const MENU_LABEL = "メニュー";
const ITEM_ICON_CLASS = "launcher-item-icon";

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const itemMark = (panel: PanelId): string => `${UI_MARKS.launcherItemPrefix}${panel}`;

const badgeText = (count: number): string => (count > HUD_LAYOUT.badge.maxCount ? HUD_LAYOUT.badge.overflowText : String(count));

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

export const createLauncher = (
  root: HTMLElement,
  handlers: Handlers,
): { setLink(state: OrcaLinkState): void; setBadge(count: number): void; close(): void; isOpen(): boolean } => {
  const doc = root.ownerDocument;
  const link: { current: OrcaLinkState } = { current: "disconnected" };
  const unread = { current: 0 };

  const backdrop = make(doc, "div", { [UI_ATTRIBUTE]: UI_MARKS.launcherBackdrop, class: "launcher-backdrop", "aria-hidden": "true" });
  const menu = make(doc, "div", { [UI_ATTRIBUTE]: UI_MARKS.launcherMenu, id: UI_MARKS.launcherMenu, role: "menu", "aria-label": MENU_LABEL });
  const handleIcon = make(doc, "span", { class: "launcher-handle-icon", "aria-hidden": "true" });
  const handle = make(
    doc,
    "button",
    {
      type: "button",
      [UI_ATTRIBUTE]: UI_MARKS.launcherHandle,
      "aria-label": MENU_LABEL,
      "aria-haspopup": "menu",
      "aria-expanded": "false",
      "aria-controls": UI_MARKS.launcherMenu,
    },
    [handleIcon],
  );
  const container = make(doc, "nav", { class: "launcher", "aria-label": MENU_LABEL }, [backdrop, menu, handle]);

  const isOpen = (): boolean => handle.getAttribute("aria-expanded") === "true";

  const setOpen = (open: boolean): void => {
    handle.setAttribute("aria-expanded", String(open));
    menu.toggleAttribute("inert", !open);
    backdrop.toggleAttribute("inert", !open);
    handleIcon.replaceChildren(createIcon(doc, open ? "close" : "menu"));
  };

  const close = (): void => {
    if (isOpen()) setOpen(false);
  };

  const dismiss = (): void => {
    if (!isOpen()) return;
    setOpen(false);
    handle.focus();
  };

  const open = (): void => {
    setOpen(true);
    menu.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    handlers.onOpen();
  };

  const select = (panel: PanelId): void => {
    dismiss();
    handlers.onSelect(panel);
  };

  const createItem = (panel: PanelId): HTMLElement => {
    const item = make(doc, "button", { type: "button", role: "menuitem", class: "launcher-item", [UI_ATTRIBUTE]: itemMark(panel) }, [
      make(doc, "span", { class: "launcher-item-label" }, [doc.createTextNode(LAUNCHER_ITEMS[panel].label)]),
      make(doc, "span", { class: ITEM_ICON_CLASS, "aria-hidden": "true" }, [createIcon(doc, panel)]),
    ]);
    item.addEventListener("click", () => select(panel));
    return item;
  };

  const createRows = (group: PanelGroup): readonly HTMLElement[] => [
    make(doc, "span", { class: "launcher-heading", "aria-hidden": "true" }, [doc.createTextNode(LAUNCHER_SECTIONS[group])]),
    ...LAUNCHER_PANEL_IDS.filter((panel) => LAUNCHER_ITEMS[panel].group === group).map(createItem),
  ];

  const createBadge = (text: string): HTMLElement =>
    make(doc, "span", { [UI_ATTRIBUTE]: UI_MARKS.badge, "aria-hidden": "true" }, [doc.createTextNode(text)]);

  const syncBadges = (): void => {
    for (const badge of container.querySelectorAll(selectorOf(UI_MARKS.badge))) badge.remove();
    const count = unread.current;
    const visible = link.current === "connected" && count >= 1;
    handle.setAttribute("aria-label", visible ? `${MENU_LABEL}（通知 ${badgeText(count)} 件）` : MENU_LABEL);
    if (!visible) return;
    handle.append(createBadge(badgeText(count)));
    menu.querySelector(`${selectorOf(itemMark("notices"))} .${ITEM_ICON_CLASS}`)?.append(createBadge(""));
  };

  const renderMenu = (): void => {
    const sections = PANEL_GROUPS.filter((group) => group === "local" || link.current === "connected").map((group) => ({
      group,
      rows: createRows(group),
    }));
    const rows = sections.flatMap((section) => section.rows);
    for (const [index, row] of rows.entries()) row.style.setProperty("--row", String(rows.length - 1 - index));
    menu.replaceChildren(
      ...sections.map(({ group, rows: members }) =>
        make(doc, "div", { class: "launcher-section", role: "group", "aria-label": LAUNCHER_SECTIONS[group] }, members),
      ),
    );
    syncBadges();
  };

  handle.addEventListener("click", () => (isOpen() ? dismiss() : open()));
  backdrop.addEventListener("click", dismiss);
  doc.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.isComposing) dismiss();
  });

  setOpen(false);
  renderMenu();
  root.append(container);

  return {
    setLink(state: OrcaLinkState): void {
      if (link.current === state) return;
      link.current = state;
      renderMenu();
    },
    setBadge(count: number): void {
      unread.current = count;
      syncBadges();
    },
    close,
    isOpen,
  };
};
