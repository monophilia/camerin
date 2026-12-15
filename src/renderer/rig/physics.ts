import { BEHAVIOR, HAIR_PHYSICS } from "../../contract/types";
import { clamp } from "./math";

export type SpringId = keyof typeof HAIR_PHYSICS.springs;
export type SpringState = { readonly pos: number; readonly vel: number };
export type HairState = Readonly<Record<SpringId, SpringState>>;

export type HairInput = {
  readonly yawVel: number;
  readonly rollVel: number;
  readonly pitchVel: number;
  readonly rollDeg: number;
  readonly velX: number;
  readonly walkPhase: number;
  readonly walkAmp: number;
  readonly tapBounce: number;
};

type DriveGain = { readonly drive: number; readonly bounce: number; readonly limit: number };

const AT_REST: SpringState = { pos: 0, vel: 0 };

const DRIVE_GAINS = {
  bangsC: { drive: 0.45, bounce: 0.25, limit: 1.0 },
  bangsSide: { drive: 0.58, bounce: 0.3, limit: 1.2 },
  sideInner: { drive: 0.72, bounce: 0.35, limit: 1.4 },
  sideOuter: { drive: 0.9, bounce: 0.4, limit: 1.6 },
} as const;

const BACK_TIP_FOLLOW = 1.12;

export const initialHairState = (): HairState => ({
  cloth: AT_REST,
  ribbon: AT_REST,
  bangsC: AT_REST,
  bangsSide: AT_REST,
  sideInner: AT_REST,
  sideOuter: AT_REST,
  backMid: AT_REST,
  backTip: AT_REST,
  sideHair: AT_REST,
  sideSkirt: AT_REST,
});

const springStep = (spring: SpringState, target: number, id: SpringId, dtSec: number): SpringState => {
  const { k, damp } = HAIR_PHYSICS.springs[id];
  const vel = spring.vel + (k * (target - spring.pos) - damp * spring.vel) * dtSec;
  return { pos: spring.pos + vel * dtSec, vel };
};

export const clampSideHairDrive = (drive: number, side: "R" | "L", kind: "inner" | "outer"): number => {
  const { inwardGain, maxInward, maxOutward } = HAIR_PHYSICS.sideHairGuard;
  const outwardSign = side === "L" ? 1 : -1;
  const outward = drive * outwardSign;
  return outward >= 0
    ? clamp(outward, 0, maxOutward[kind]) * outwardSign
    : clamp(outward * inwardGain, -maxInward, 0) * outwardSign;
};

export const stepHairPhysics = (state: HairState, input: HairInput, dtSec: number): HairState => {
  const dt = Math.min(dtSec, BEHAVIOR.maxStepSec);
  const velTrail = clamp(input.velX * 3.8, -1.6, 1.6);
  const walkSway = Math.cos(input.walkPhase * 0.5) * input.walkAmp * 0.35;
  const gravityPull = -clamp(input.rollDeg, -8, 8) * 0.045;
  const headInertia = -input.yawVel * 0.022 - input.rollVel * 0.032;
  const verticalBounce = clamp(-input.pitchVel * 0.008 + input.tapBounce * 0.85, -0.8, 1.0);
  const motionDrive = clamp(headInertia + gravityPull - velTrail * 0.5, -1.8, 1.8);
  const driven = ({ drive, bounce, limit }: DriveGain): number => clamp(motionDrive * drive + verticalBounce * bounce, -limit, limit);
  const backMid = springStep(state.backMid, clamp(motionDrive - velTrail * 0.35, -1.8, 1.8), "backMid", dt);
  return {
    cloth: springStep(state.cloth, clamp(-input.yawVel * 0.008 - velTrail * 0.5 + walkSway, -1.4, 1.4), "cloth", dt),
    ribbon: springStep(
      state.ribbon,
      clamp(-input.yawVel * 0.012 - velTrail * 0.45 + walkSway + input.tapBounce * 0.6, -1.4, 1.4),
      "ribbon",
      dt,
    ),
    bangsC: springStep(state.bangsC, driven(DRIVE_GAINS.bangsC), "bangsC", dt),
    bangsSide: springStep(state.bangsSide, driven(DRIVE_GAINS.bangsSide), "bangsSide", dt),
    sideInner: springStep(state.sideInner, driven(DRIVE_GAINS.sideInner), "sideInner", dt),
    sideOuter: springStep(state.sideOuter, driven(DRIVE_GAINS.sideOuter), "sideOuter", dt),
    backMid,
    backTip: springStep(state.backTip, backMid.pos * BACK_TIP_FOLLOW, "backTip", dt),
    sideHair: springStep(state.sideHair, Math.cos(input.walkPhase) * input.walkAmp * 0.28, "sideHair", dt),
    sideSkirt: springStep(state.sideSkirt, Math.sin(input.walkPhase * 0.5) * input.walkAmp * 0.42, "sideSkirt", dt),
  };
};
