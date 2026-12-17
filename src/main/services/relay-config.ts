import { RELAY, RELAY_ENV } from "../../contract/types";
import type { RelayConfig, RelayConfigFailure, Result } from "../../contract/types";

type Env = Readonly<Record<string, string | undefined>>;
type Parsed<T> = Result<T, RelayConfigFailure>;

const fail = (code: RelayConfigFailure): { readonly ok: false; readonly code: RelayConfigFailure } => ({ ok: false, code });

const parsePort = (raw: string | undefined): Parsed<number> => {
  const port = raw === undefined ? RELAY.defaultPort : /^[0-9]+$/.test(raw) ? Number(raw) : Number.NaN;
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? { ok: true, value: port } : fail("relay-config-port");
};

const parsePublicUrl = (raw: string): Parsed<string> => {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  const valid =
    url !== null &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === "" &&
    (url.pathname === "/" || url.pathname === "");
  return valid ? { ok: true, value: url.href.replace(/\/$/, "") } : fail("relay-config-public-url");
};

const nonEmptyOrNull = (raw: string | undefined): string | null => (raw === undefined || raw === "" ? null : raw);

export const parseRelayConfig = (env: Env, isAbsolute: (path: string) => boolean): Parsed<RelayConfig> => {
  const dataDir = env[RELAY_ENV.dataDir];
  if (dataDir === undefined || !isAbsolute(dataDir)) return fail("relay-config-data-dir");
  const assetRoot = env[RELAY_ENV.assetRoot];
  if (assetRoot === undefined || !isAbsolute(assetRoot)) return fail("relay-config-asset-root");
  const host = env[RELAY_ENV.host] ?? RELAY.defaultHost;
  if (host === "") return fail("relay-config-host");
  const port = parsePort(env[RELAY_ENV.port]);
  if (!port.ok) return port;
  const publicUrl = parsePublicUrl(env[RELAY_ENV.publicUrl] ?? `http://${host}:${port.value}`);
  if (!publicUrl.ok) return publicUrl;
  const extra = (env[RELAY_ENV.allowedHosts] ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter((value) => value !== "");
  const allowedHosts = [
    ...new Set(
      [`${host}:${port.value}`, `${RELAY.defaultHost}:${port.value}`, `localhost:${port.value}`, ...extra].map((value) =>
        value.toLowerCase(),
      ),
    ),
  ];
  return {
    ok: true,
    value: {
      dataDir,
      assetRoot,
      host,
      port: port.value,
      allowedHosts,
      publicUrl: publicUrl.value,
      orcaCliPath: nonEmptyOrNull(env[RELAY_ENV.orcaCli]),
      webRoot: nonEmptyOrNull(env[RELAY_ENV.webRoot]),
    },
  };
};
