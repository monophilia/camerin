import { UNINTERRUPTIBLE_CLIPS } from "../../contract/types";
import type { ClickOutcome, ExecutorState, Plan } from "../../contract/types";

export const tapSpeechIndex = (plan: Plan): number => plan.steps.findIndex((step) => step.kind === "speak");

export const inUninterruptibleClip = (state: ExecutorState): boolean => {
  const step = state.plan.steps[state.stepIndex];
  return step?.kind === "clip" && UNINTERRUPTIBLE_CLIPS.includes(step.clip);
};

export const decideClick = (state: ExecutorState): ClickOutcome => {
  if (state.plan.behavior === "return-greet") return state.stepIndex < tapSpeechIndex(state.plan) ? "ignored" : "retalk";
  if (inUninterruptibleClip(state)) return "queued";
  if (state.posture === "seated") return "stand-then-return";
  return "return-now";
};
