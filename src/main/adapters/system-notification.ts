import { Notification } from "electron";

export const showSystemNotification = (title: string, body: string, onClick: () => void): void => {
  const notification = new Notification({ title, body });
  notification.on("click", () => onClick());
  notification.show();
};
