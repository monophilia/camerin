import { SYSTEM_NOTIFICATION_KINDS, TRAY } from "../../contract/types";
import type { NoticeKind, OrcaLinkState, PresenceMode, StoreData } from "../../contract/types";

export const unreadCount = (store: StoreData): number =>
  store.orca.notices.filter((notice) => !notice.read).length +
  store.orca.questions.filter((question) => !question.answered).length;

export const shouldSystemNotify = (kind: NoticeKind, mode: PresenceMode): boolean =>
  mode === "hidden" && SYSTEM_NOTIFICATION_KINDS.includes(kind);

export const trayTitle = (unread: number): string => (unread > 0 ? `${TRAY.shortLabel} ${unread}` : TRAY.shortLabel);

export const trayTitleFor = (store: StoreData, link: OrcaLinkState): string =>
  trayTitle(link === "connected" ? unreadCount(store) : 0);
