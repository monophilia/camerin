import { APP_PROTOCOL } from "../../contract/types";

const CLIPBOARD_WRITE = "clipboard-sanitized-write";

export const isPermissionAllowed = (permission: string, requestingUrl: string): boolean =>
  permission === CLIPBOARD_WRITE && requestingUrl === APP_PROTOCOL.entry;
