import { Menu, Tray, nativeImage } from "electron";
import { TRAY } from "../../contract/types";
import { APP_DISPLAY_NAME } from "../../shared/app-identity";

export const createTray = (handlers: { open(): void; quit(): void }): { setTitle(title: string): void } => {
  const tray = new Tray(nativeImage.createEmpty());
  tray.setTitle(TRAY.shortLabel);
  tray.setToolTip(APP_DISPLAY_NAME);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "お部屋を開く", click: () => handlers.open() },
      { label: "終了", click: () => handlers.quit() },
    ]),
  );
  return { setTitle: (title) => tray.setTitle(title) };
};
