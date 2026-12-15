import { Notification } from "electron";

const shown = new Set<Notification>();

export const showSystemNotification = (title: string, body: string, onClick: () => void): void => {
  const notification = new Notification({ title, body });
  const release = (): void => {
    shown.delete(notification);
  };
  notification.on("click", () => {
    release();
    onClick();
  });
  notification.on("close", release);
  shown.add(notification);
  notification.show();
};
