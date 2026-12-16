import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { MCP, RELAY } from "../../src/contract/types";
import { loadOrCreateToken, regenerateToken, secretEquals, tokenMatches } from "../../src/main/adapters/mcp-token";

const makeDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), "character-room-relay-token-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
};

const BASE64URL_43 = /^[A-Za-z0-9_-]{43}$/;

describe("relay tokens", () => {
  it("tr-token-files: 2 種のトークンはモード 0600 で別の値に作られ、読み直すと同じ値になる", async () => {
    const dir = await makeDir();
    const mcp = await loadOrCreateToken(dir, MCP.tokenFile);
    const client = await loadOrCreateToken(dir, RELAY.clientTokenFile);

    expect([
      (await stat(join(dir, RELAY.clientTokenFile))).mode & 0o777,
      (await stat(join(dir, MCP.tokenFile))).mode & 0o777,
      mcp === client,
      BASE64URL_43.test(client),
      await loadOrCreateToken(dir, RELAY.clientTokenFile),
      await loadOrCreateToken(dir, MCP.tokenFile),
    ]).toEqual([0o600, 0o600, false, true, client, mcp]);
  });

  it("tr-token-files: MCP のトークンの再発行はクライアントのトークンを変えない", async () => {
    const dir = await makeDir();
    const client = await loadOrCreateToken(dir, RELAY.clientTokenFile);
    const mcp = await loadOrCreateToken(dir, MCP.tokenFile);

    const renewed = await regenerateToken(dir, MCP.tokenFile);

    expect([renewed === mcp, (await readFile(join(dir, MCP.tokenFile), "utf8")).trim(), await loadOrCreateToken(dir, RELAY.clientTokenFile)]).toEqual([
      false,
      renewed,
      client,
    ]);
  });

  it("tr-token-files: 43 文字の base64url でない中身は作り直し、合う中身はそのまま使う", async () => {
    const dir = await makeDir();
    const valid = "A".repeat(43);
    await writeFile(join(dir, MCP.tokenFile), `${valid}\n`);
    await writeFile(join(dir, RELAY.clientTokenFile), "short");

    const kept = await loadOrCreateToken(dir, MCP.tokenFile);
    const rebuilt = await loadOrCreateToken(dir, RELAY.clientTokenFile);

    expect([kept, rebuilt === "short", BASE64URL_43.test(rebuilt), (await readFile(join(dir, RELAY.clientTokenFile), "utf8")).trim()]).toEqual([
      valid,
      false,
      true,
      rebuilt,
    ]);
  });

  it("tr-token-files: secretEquals は同じ値だけ true で、長さが違っても例外にならない", () => {
    expect([secretEquals("abc", "abc"), secretEquals("abc", "abd"), secretEquals("abc", "abcd"), tokenMatches("Bearer abc", "abc")]).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });
});
