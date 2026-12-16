import { describe, expect, it } from "vitest";
import { parseRelayConfig } from "../../../src/main/services/relay-config";

const isAbsolute = (p: string): boolean => p.startsWith("/");

const base = { CAMERIN_DATA_DIR: "/var/camerin", CAMERIN_ASSET_ROOT: "/opt/assets" };

describe("parseRelayConfig", () => {
  it("tu-config-defaults: dataDir と assetRoot だけで既定値が入る", () => {
    const expectedDefaults = {
      dataDir: "/var/camerin",
      assetRoot: "/opt/assets",
      host: "127.0.0.1",
      port: 47821,
      allowedHosts: ["127.0.0.1:47821", "localhost:47821"],
      publicUrl: "http://127.0.0.1:47821",
      orcaCliPath: null,
      webRoot: null,
    };
    expect(parseRelayConfig(base, isAbsolute)).toEqual({ ok: true, value: expectedDefaults });
  });

  it("tu-config-hosts: allowedHosts は小文字・空を除く・重複なし", () => {
    const result = parseRelayConfig(
      { ...base, CAMERIN_HOST: "0.0.0.0", CAMERIN_ALLOWED_HOSTS: " Relay.LAN:47821 , ,192.168.0.120:47821" },
      isAbsolute,
    );
    const expectedHosts = ["0.0.0.0:47821", "127.0.0.1:47821", "localhost:47821", "relay.lan:47821", "192.168.0.120:47821"];
    expect(result.ok && result.value.allowedHosts).toEqual(expectedHosts);
  });

  const invalidCases = [
    { name: "dataDir 無し", env: { CAMERIN_ASSET_ROOT: "/opt/assets" }, code: "relay-config-data-dir" },
    { name: "assetRoot が相対", env: { ...base, CAMERIN_ASSET_ROOT: "assets" }, code: "relay-config-asset-root" },
    { name: "port abc", env: { ...base, CAMERIN_PORT: "abc" }, code: "relay-config-port" },
    { name: "port 0", env: { ...base, CAMERIN_PORT: "0" }, code: "relay-config-port" },
    { name: "port 65536", env: { ...base, CAMERIN_PORT: "65536" }, code: "relay-config-port" },
    { name: "port 1.5", env: { ...base, CAMERIN_PORT: "1.5" }, code: "relay-config-port" },
    { name: "host 空", env: { ...base, CAMERIN_HOST: "" }, code: "relay-config-host" },
    { name: "publicUrl パス", env: { ...base, CAMERIN_PUBLIC_URL: "http://h:1/x" }, code: "relay-config-public-url" },
    { name: "publicUrl 利用者情報", env: { ...base, CAMERIN_PUBLIC_URL: "http://u@h:1" }, code: "relay-config-public-url" },
    { name: "publicUrl ftp", env: { ...base, CAMERIN_PUBLIC_URL: "ftp://h" }, code: "relay-config-public-url" },
  ] as const;

  it.each(invalidCases)("tu-config-invalid: $name", ({ env, code }) => {
    expect(parseRelayConfig(env, isAbsolute)).toEqual({ ok: false, code });
  });

  it.each(["1", "65535"])("tu-config-port-bounds: port %s は通る", (port) => {
    expect(parseRelayConfig({ ...base, CAMERIN_PORT: port }, isAbsolute).ok).toBe(true);
  });
});
