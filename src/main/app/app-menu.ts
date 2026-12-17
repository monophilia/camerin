import { APP_DISPLAY_NAME } from "../../shared/app-identity";

export type AppMenuItem =
  | { readonly role: "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll" | "hide" | "hideOthers" | "unhide" }
  | { readonly label: string; readonly accelerator: string; click(): void }
  | { readonly type: "separator" };

export type AppMenu = { readonly label: string; readonly submenu: AppMenuItem[] };

export const appMenuTemplate = (handlers: { close(): void }): AppMenu[] => [
  {
    label: APP_DISPLAY_NAME,
    submenu: [
      { role: "hide" },
      { role: "hideOthers" },
      { role: "unhide" },
      { type: "separator" },
      { label: "閉じる", accelerator: "CommandOrControl+Q", click: () => handlers.close() },
    ],
  },
  {
    label: "編集",
    submenu: [
      { role: "undo" },
      { role: "redo" },
      { type: "separator" },
      { role: "cut" },
      { role: "copy" },
      { role: "paste" },
      { role: "selectAll" },
    ],
  },
];
