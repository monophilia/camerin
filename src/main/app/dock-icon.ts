export type DockImage = { isEmpty(): boolean };

export type DockIconPorts<I extends DockImage> = {
  readonly isPackaged: boolean;
  readonly platform: string;
  readonly dock: { setIcon(image: I): void } | undefined;
  load(path: string): I;
};

const loadImage = <I extends DockImage>(ports: DockIconPorts<I>, path: string): I | null => {
  try {
    const image = ports.load(path);
    return image.isEmpty() ? null : image;
  } catch {
    return null;
  }
};

export const applyDevDockIcon = <I extends DockImage>(ports: DockIconPorts<I>, path: string): boolean => {
  const { dock } = ports;
  if (ports.isPackaged || ports.platform !== "darwin" || dock === undefined) return false;
  const image = loadImage(ports, path);
  if (image === null) return false;
  dock.setIcon(image);
  return true;
};
