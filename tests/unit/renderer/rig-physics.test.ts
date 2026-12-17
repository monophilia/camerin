import { describe, expect, it } from "vitest";
import { HAIR_PHYSICS } from "../../../src/contract/types";
import { clampSideHairDrive, initialHairState, stepHairPhysics } from "../../../src/renderer/rig/physics";
import type { HairInput, HairState } from "../../../src/renderer/rig/physics";

const DT = 1 / 60;
const STILL: HairInput = { yawVel: 0, rollVel: 0, pitchVel: 0, rollDeg: 0, velX: 0, walkPhase: 0, walkAmp: 0, tapBounce: 0 };

const simulate = (inputAt: (step: number) => HairInput, steps: number, dtSec: number = DT): readonly HairState[] =>
  Array.from({ length: steps }).reduce<readonly HairState[]>(
    (history, _, step) => [...history, stepHairPhysics(history.at(-1) ?? initialHairState(), inputAt(step), dtSec)],
    [],
  );

const lastOf = (history: readonly HairState[]): HairState => history.at(-1) ?? initialHairState();

const displacements = (state: HairState): readonly number[] => Object.values(state).map(({ pos }) => Math.abs(pos));

const unsettled = (state: HairState): boolean =>
  Object.values(state).some(({ pos, vel }) => Math.abs(pos) >= HAIR_PHYSICS.rest.epsilon || Math.abs(vel) >= HAIR_PHYSICS.rest.epsilon);

describe("髪・服・リボンのバネ", () => {
  it("tr-physics-no-time: 入力がすべて 0 のまま 10 秒進めても、どのバネも 0 から動かない", () => {
    const history = simulate(() => STILL, 600);
    const maxAbsDisplacement = Math.max(...history.flatMap(displacements));

    expect(maxAbsDisplacement).toBe(0);
  });

  it("tr-physics-rest: 頭を振った後に入力を 0 にすると、3 秒以内にどのバネも変位と速度が 0.005 未満になる", () => {
    const shaking = (step: number): HairInput => ({
      ...STILL,
      yawVel: Math.floor(step / 6) % 2 === 0 ? 90 : -90,
      rollVel: Math.floor(step / 6) % 2 === 0 ? 40 : -40,
      pitchVel: 60,
      velX: 0.8,
      rollDeg: 8,
    });
    const shaken = simulate(shaking, 60);
    const settling = Array.from({ length: 360 }).reduce<readonly HairState[]>(
      (history, _) => [...history, stepHairPhysics(history.at(-1) ?? lastOf(shaken), STILL, DT)],
      [],
    );
    const settledWithinSec = (settling.map(unsettled).lastIndexOf(true) + 1) * DT;

    expect(Math.max(...displacements(lastOf(shaken)))).toBeGreaterThan(0.5);
    expect(settledWithinSec).toBeLessThanOrEqual(HAIR_PHYSICS.rest.withinSec);
  });

  it("tr-physics-inertia: 頭を右へ回すと、前髪と横髪は回転と逆の向きへ遅れて動く", () => {
    const yawVel = 30;
    const state = lastOf(simulate(() => ({ ...STILL, yawVel }), 20));

    expect(Math.sign(state.bangsC.pos)).toBe(-Math.sign(yawVel));
    expect([state.bangsSide, state.sideInner, state.sideOuter].map(({ pos }) => Math.sign(pos))).toEqual([-1, -1, -1]);
  });

  it("tr-physics-tap: タップの跳ねは、髪を縦に揺らす（横の入力が無くても変位が出る）", () => {
    const state = lastOf(simulate(() => ({ ...STILL, tapBounce: 1 }), 12));

    expect(Math.abs(state.bangsC.pos)).toBeGreaterThan(0.005);
  });

  it("tr-physics-side-walk: 横向きの髪とスカートは、歩行の振幅が 0 なら動かず、振幅が在れば動く", () => {
    const sideMax = (walkAmp: number): number =>
      Math.max(
        ...simulate((step) => ({ ...STILL, walkPhase: step * 0.3, walkAmp }), 120).flatMap(({ sideHair, sideSkirt }) => [
          Math.abs(sideHair.pos),
          Math.abs(sideSkirt.pos),
        ]),
      );
    const stillMax = sideMax(0);
    const walkingMax = sideMax(1);

    expect([stillMax, walkingMax > 0.005]).toEqual([0, true]);
  });

  it("tr-physics-guard: 横髪の駆動は、外向きはそのまま通り、内向きは 8% に弱まって 0.06 で止まる", () => {
    expect([
      clampSideHairDrive(-0.5, "R", "inner"),
      clampSideHairDrive(0.5, "R", "inner"),
      clampSideHairDrive(5, "R", "inner"),
    ]).toEqual([-0.5, 0.04, 0.06]);
  });

  it("tr-physics-big-dt: 1 秒の dt を渡しても、変位は有限の範囲に収まる", () => {
    const state = lastOf(simulate(() => ({ ...STILL, yawVel: 90, tapBounce: 1 }), 5, 1));

    expect(Number.isFinite(state.bangsC.pos) && Math.abs(state.bangsC.pos) < 5).toBe(true);
  });
});
