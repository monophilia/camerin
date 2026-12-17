import { BrowserWindow } from "electron";
import { WINDOW } from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";
import { isPermissionAllowed } from "./permission";

export const createRoomWindow = (preloadPath: string): BrowserWindow => {
  const window = new BrowserWindow({
    width: WINDOW.widthPx,
    height: WINDOW.heightPx,
    minWidth: WINDOW.minWidthPx,
    minHeight: WINDOW.minHeightPx,
    show: false,
    title: APP_DISPLAY_NAME,
    webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.on("page-title-updated", (event) => {
    event.preventDefault();
  });
  window.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.session.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    callback(isPermissionAllowed(permission, details.requestingUrl));
  });
  window.webContents.session.setPermissionCheckHandler((_webContents, permission, _requestingOrigin, details) =>
    isPermissionAllowed(permission, details.requestingUrl ?? ""),
  );
  return window;
};
