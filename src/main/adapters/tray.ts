import { Menu, Tray, nativeImage } from "electron";
import { TRAY, UI_MESSAGES } from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";

export const createTray = (handlers: { open(): void; hide(): void; quit(): void }): { setTitle(title: string): void } => {
  const tray = new Tray(nativeImage.createEmpty());
  tray.setTitle(TRAY.shortLabel);
  tray.setToolTip(APP_DISPLAY_NAME);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "お部屋を開く", click: () => handlers.open() },
      { label: UI_MESSAGES.windowHide, click: () => handlers.hide() },
      { label: "終了", click: () => handlers.quit() },
    ]),
  );
  return { setTitle: (title) => tray.setTitle(title) };
};
