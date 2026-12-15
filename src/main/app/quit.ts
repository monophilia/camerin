export type QuitEvent = { preventDefault(): void };

export type QuitApp = {
  on(event: "before-quit", listener: (event: QuitEvent) => void): void;
  quit(): void;
};

export type QuitPorts = {
  readonly app: QuitApp;
  stopTimers(): void;
  closeMcp(): Promise<void>;
  closeEngine(): Promise<void>;
};

export type QuitControl = {
  requestQuit(): Promise<void>;
  allowsWindowClose(): boolean;
};

type Phase = "running" | "stopping" | "quitting";

const ignoreFailure = (): void => undefined;

export const createQuitControl = (ports: QuitPorts): QuitControl => {
  const phaseRef: { current: Phase } = { current: "running" };

  ports.app.on("before-quit", () => {
    if (phaseRef.current === "quitting") return;
    phaseRef.current = "quitting";
    ports.stopTimers();
    void ports.closeMcp().catch(ignoreFailure);
    void ports.closeEngine().catch(ignoreFailure);
  });

  const requestQuit = async (): Promise<void> => {
    if (phaseRef.current !== "running") return;
    phaseRef.current = "stopping";
    ports.stopTimers();
    await ports.closeMcp().catch(ignoreFailure);
    await ports.closeEngine().catch(ignoreFailure);
    phaseRef.current = "quitting";
    ports.app.quit();
  };

  return { requestQuit, allowsWindowClose: () => phaseRef.current === "quitting" };
};
