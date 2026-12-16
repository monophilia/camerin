import { isAbsolute } from "node:path";
import { parseRelayConfig } from "../services/relay-config";
import { startRelay } from "./relay";

const START_FAILED = "relay-start-failed";

const exitWith = (code: string): void => {
  process.stderr.write(`${code}\n`, () => process.exit(1));
};

export const main = async (): Promise<void> => {
  const config = parseRelayConfig(process.env, isAbsolute);
  if (!config.ok) return exitWith(config.code);
  await startRelay(config.value);
};

main().catch(() => exitWith(START_FAILED));
