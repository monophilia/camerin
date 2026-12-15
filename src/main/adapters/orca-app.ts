import type { Result } from "../../contract/types";

const APP_SUFFIX = ".app";

const MISSING: Result<true, "orca-app-missing"> = { ok: false, code: "orca-app-missing" };
const OPENED: Result<true, "orca-app-missing"> = { ok: true, value: true };

export const openOrcaApp = async (
  appPath: string,
  deps: { exists(path: string): boolean; open(path: string): Promise<string> },
): Promise<Result<true, "orca-app-missing">> => {
  if (!appPath.endsWith(APP_SUFFIX) || !deps.exists(appPath)) return MISSING;
  const failure = await deps.open(appPath);
  return failure === "" ? OPENED : MISSING;
};
