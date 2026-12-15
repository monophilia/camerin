import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MCP } from "../../contract/types";

const BEARER_PREFIX = "Bearer ";

const writeNewToken = async (dir: string): Promise<string> => {
  const file = join(dir, MCP.tokenFile);
  const temp = `${file}.${randomUUID()}.tmp`;
  const token = randomBytes(MCP.tokenBytes).toString("base64url");
  try {
    await writeFile(temp, token, { encoding: "utf8", mode: MCP.tokenFileMode });
    await rename(temp, file);
    return token;
  } catch (error) {
    await rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
};

export const loadOrCreateToken = async (dir: string): Promise<string> => {
  const saved = await readFile(join(dir, MCP.tokenFile), "utf8").then(
    (text) => text.trim(),
    () => "",
  );
  return saved === "" ? writeNewToken(dir) : saved;
};

export const regenerateToken = (dir: string): Promise<string> => writeNewToken(dir);

const bearerValue = (header: string | undefined): string | null =>
  header?.startsWith(BEARER_PREFIX) === true ? header.slice(BEARER_PREFIX.length) : null;

export const tokenMatches = (header: string | undefined, token: string): boolean => {
  const value = bearerValue(header);
  if (value === null) return false;
  const given = Buffer.from(value);
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
};
