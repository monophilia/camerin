import { powerMonitor } from "electron";
import { PRESENCE_TIMING } from "../../contract/types";
import type { PowerSource } from "../../contract/types";

export const createPowerSource = (): PowerSource => ({
  idleSeconds: () => powerMonitor.getSystemIdleTime(),
  locked: () => powerMonitor.getSystemIdleState(PRESENCE_TIMING.idleThresholdSec) === "locked",
  onBattery: () => powerMonitor.isOnBatteryPower(),
  onSuspend: (listener) => {
    powerMonitor.on("suspend", listener);
  },
  onLock: (listener) => {
    powerMonitor.on("lock-screen", listener);
  },
  onPowerSourceChanged: (listener) => {
    powerMonitor.on("on-battery", () => listener(true));
    powerMonitor.on("on-ac", () => listener(false));
  },
});
