import { PRESENCE_TIMING, PRESENCE_TRANSITIONS } from "../../contract/types";
import type { PresenceEffect, PresenceEvent, PresenceState } from "../../contract/types";

export const classifyIdleSample = (idleSec: number, locked: boolean): PresenceEvent => {
  if (locked) return "locked";
  return idleSec >= PRESENCE_TIMING.idleThresholdSec ? "idle" : "active";
};

export const reducePresence = (
  state: PresenceState,
  event: PresenceEvent,
): { state: PresenceState; effect: PresenceEffect } => {
  const { mode, intent, effect } = PRESENCE_TRANSITIONS[state.mode][event];
  return { state: { mode, intent: intent === "keep" ? state.intent : intent }, effect };
};
