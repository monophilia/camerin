import { describe, expect, it } from "vitest";
import { applyDevDockIcon } from "../../../src/main/app/dock-icon";
import type { DockIconPorts, DockImage } from "../../../src/main/app/dock-icon";

const PATH = "/repo/assets/icon/dock-dev.png";

const image = (empty: boolean): DockImage => ({ isEmpty: () => empty });

type Overrides = {
  readonly isPackaged?: boolean;
  readonly platform?: string;
  readonly dock?: boolean;
  readonly empty?: boolean;
  readonly throws?: boolean;
};

const setup = (overrides: Overrides = {}) => {
  const loaded: string[] = [];
  const set: DockImage[] = [];
  const ports: DockIconPorts<DockImage> = {
    isPackaged: overrides.isPackaged ?? false,
    platform: overrides.platform ?? "darwin",
    dock:
      overrides.dock === false
        ? undefined
        : {
            setIcon: (next) => {
              set.push(next);
            },
          },
    load: (path) => {
      loaded.push(path);
      if (overrides.throws === true) throw new Error("unreadable");
      return image(overrides.empty ?? false);
    },
  };
  return { ports, loaded, set };
};

describe("applyDevDockIcon", () => {
  it("ts-dock-dev: パッケージされていない macOS の起動では、PNG を読み、空でなければ Dock のアイコンにする", () => {
    const rig = setup();
    const applied = applyDevDockIcon(rig.ports, PATH);
    expect({ applied, loaded: rig.loaded, set: rig.set.length }).toEqual({ applied: true, loaded: [PATH], set: 1 });
  });

  it.each([
    { name: "パッケージ版", overrides: { isPackaged: true } },
    { name: "macOS 以外", overrides: { platform: "linux" } },
    { name: "Dock が無い", overrides: { dock: false } },
  ])("ts-dock-dev: $name では、PNG を読まず Dock のアイコンも変えない", ({ overrides }) => {
    const rig = setup(overrides);
    const applied = applyDevDockIcon(rig.ports, PATH);
    expect({ applied, loaded: rig.loaded, set: rig.set.length }).toEqual({ applied: false, loaded: [], set: 0 });
  });

  it.each([
    { name: "読めた画像が空", overrides: { empty: true } },
    { name: "読み込みが例外を投げる", overrides: { throws: true } },
  ])("ts-dock-dev: $name 時は、Dock のアイコンを変えずに続ける", ({ overrides }) => {
    const rig = setup(overrides);
    const applied = applyDevDockIcon(rig.ports, PATH);
    expect({ applied, set: rig.set.length }).toEqual({ applied: false, set: 0 });
  });
});
