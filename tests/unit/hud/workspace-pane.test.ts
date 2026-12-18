import { describe, expect, it, vi } from "vitest";
import { LAUNCHER_ITEMS, PANE_TAB_IDS, PANEL_IDS, UI_ATTRIBUTE, UI_MARKS, UI_MESSAGES } from "../../../src/contract/types";
import type { PanelId } from "../../../src/contract/types";
import { createWorkspacePane } from "../../../src/renderer/hud/workspace-pane";

const selectorOf = (mark: string): string => `[${UI_ATTRIBUTE}="${mark}"]`;

const tabMark = (panel: PanelId): string => `${UI_MARKS.paneTabPrefix}${panel}`;

const setup = () => {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const onSelect = vi.fn<(panel: PanelId) => void>();
  const onToggle = vi.fn<() => void>();
  const pane = createWorkspacePane(root, { onSelect, onToggle });
  const tabIds = (): readonly (string | null)[] =>
    Array.from(root.querySelectorAll(`[${UI_ATTRIBUTE}^="${UI_MARKS.paneTabPrefix}"]`), (tab) => tab.getAttribute(UI_ATTRIBUTE));
  const tab = (panel: PanelId): HTMLElement | null => root.querySelector<HTMLElement>(selectorOf(tabMark(panel)));
  const badges = (): number => tab("notices")?.querySelectorAll(selectorOf(UI_MARKS.badge)).length ?? 0;
  return { root, pane, onSelect, onToggle, tabIds, tab, badges };
};

describe("workspace pane", () => {
  it("PANE_TAB_IDS は PanelId のすべてを含む", () => {
    expect([...PANE_TAB_IDS].sort()).toEqual([...PANEL_IDS].sort());
  });

  it("th-pane-tabs: タブは PANE_TAB_IDS の順に並び、選択中だけ aria-selected が true。押すと onSelect に id が渡り、locked では settings 以外が disabled", () => {
    const { pane, onSelect, tabIds, tab } = setup();
    pane.setTabs({ tabs: ["settings", "chat", "news"], selected: "chat", locked: false });
    expect(tabIds()).toEqual(["pane-tab:news", "pane-tab:chat", "pane-tab:settings"]);
    expect(["news", "chat", "settings"].map((id) => tab(id as PanelId)?.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    expect(tab("news")?.textContent).toBe(LAUNCHER_ITEMS.news.label);
    tab("news")?.click();
    expect(onSelect.mock.calls).toEqual([["news"]]);
    pane.setTabs({ tabs: ["settings", "chat", "news"], selected: "settings", locked: true });
    expect(["news", "chat", "settings"].map((id) => tab(id as PanelId)?.hasAttribute("disabled"))).toEqual([true, true, false]);
  });

  it("th-pane-tabs: 枠は workspace-pane の中に tablist と pane-slot を持ち、slot を返す", () => {
    const { root, pane } = setup();
    const section = root.querySelector(selectorOf(UI_MARKS.workspacePane));
    expect({
      tablist: section?.querySelector(selectorOf(UI_MARKS.paneTabs))?.getAttribute("role") ?? null,
      slotInside: section?.querySelector(selectorOf(UI_MARKS.paneSlot)) === pane.slot,
    }).toEqual({ tablist: "tablist", slotInside: true });
  });

  it("th-pane-toggle: setOpen で aria-expanded・aria-label・hidden・inert が切り替わり、押すと onToggle が 1 回呼ばれる。ボタンはペインの外に在る", () => {
    const { root, pane, onToggle } = setup();
    const toggle = root.querySelector<HTMLElement>(selectorOf(UI_MARKS.paneToggle));
    const section = root.querySelector(selectorOf(UI_MARKS.workspacePane));
    pane.setOpen(true);
    const open = [toggle?.getAttribute("aria-expanded"), toggle?.getAttribute("aria-label"), section?.hasAttribute("hidden"), section?.hasAttribute("inert")];
    pane.setOpen(false);
    const closed = [toggle?.getAttribute("aria-expanded"), toggle?.getAttribute("aria-label"), section?.hasAttribute("hidden"), section?.hasAttribute("inert")];
    toggle?.click();
    expect(open).toEqual(["true", UI_MESSAGES.paneCollapse, false, false]);
    expect(closed).toEqual(["false", UI_MESSAGES.paneExpand, true, true]);
    expect({ calls: onToggle.mock.calls.length, outside: section?.contains(toggle ?? null), icons: toggle?.querySelectorAll("svg").length }).toEqual({
      calls: 1,
      outside: false,
      icons: 1,
    });
  });

  it("th-pane-badge: setBadge(1) で notices に badge が 1 つ、0 で 0。setTabs で描き直しても件数が残る。通知のタブが無い間は付かない", () => {
    const { pane, tab, badges } = setup();
    pane.setBadge(3);
    const withoutTab = badges();
    pane.setTabs({ tabs: ["news", "notices"], selected: "news", locked: false });
    const afterTabs = badges();
    pane.setBadge(1);
    const one = badges();
    const label = tab("notices")?.getAttribute("aria-label") ?? null;
    pane.setBadge(0);
    const zero = [badges(), tab("notices")?.hasAttribute("aria-label")];
    pane.setBadge(12);
    const overflow = tab("notices")?.getAttribute("aria-label") ?? null;
    pane.setTabs({ tabs: ["news", "notices"], selected: "news", locked: false });
    expect({ withoutTab, afterTabs, one, label, zero, overflow, redrawn: badges() }).toEqual({
      withoutTab: 0,
      afterTabs: 1,
      one: 1,
      label: "通知（未読 1 件）",
      zero: [0, false],
      overflow: "通知（未読 9+ 件）",
      redrawn: 1,
    });
  });
});
