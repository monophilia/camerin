import { BrowserWindow } from "electron";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";
import { isPermissionAllowed } from "./permission";

const WINDOW_SIZE = { width: 1280, height: 800 } as const;

export const createRoomWindow = (preloadPath: string): BrowserWindow => {
  const window = new BrowserWindow({
    ...WINDOW_SIZE,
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
