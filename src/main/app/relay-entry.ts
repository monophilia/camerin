import { isAbsolute } from "node:path";
import { RELAY_ENV } from "../../contract/types";
import { parseRelayConfig } from "../services/relay-config";
import { startRelay } from "./relay";

const START_FAILED = "relay-start-failed";

const exitWith = (code: string): void => {
  process.stderr.write(`${code}\n`, () => process.exit(1));
};

const sidecarNonceOf = (env: NodeJS.ProcessEnv): string | null => {
  const nonce = env[RELAY_ENV.sidecarNonce];
  return nonce === undefined || nonce === "" ? null : nonce;
};

export const main = async (): Promise<void> => {
  const config = parseRelayConfig(process.env, isAbsolute);
  if (!config.ok) return exitWith(config.code);
  await startRelay(config.value, sidecarNonceOf(process.env));
};

main().catch(() => exitWith(START_FAILED));
