import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { RELAY } from "../../contract/types";
import { replaceFileDurably } from "./durable-file";

const BEARER_PREFIX = "Bearer ";
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

const writeNewToken = async (dir: string, fileName: string): Promise<string> => {
  const token = randomBytes(RELAY.tokenBytes).toString("base64url");
  await replaceFileDurably(join(dir, fileName), token, RELAY.tokenFileMode);
  return token;
};

export const loadOrCreateToken = async (dir: string, fileName: string): Promise<string> => {
  const saved = await readFile(join(dir, fileName), "utf8").then(
    (text) => text.trim(),
    () => "",
  );
  return TOKEN_SHAPE.test(saved) ? saved : writeNewToken(dir, fileName);
};

export const regenerateToken = (dir: string, fileName: string): Promise<string> => writeNewToken(dir, fileName);

export const secretEquals = (given: string, expected: string): boolean => {
  const givenBytes = Buffer.from(given);
  const expectedBytes = Buffer.from(expected);
  return givenBytes.length === expectedBytes.length && timingSafeEqual(givenBytes, expectedBytes);
};

const bearerValue = (header: string | undefined): string | null =>
  header?.startsWith(BEARER_PREFIX) === true ? header.slice(BEARER_PREFIX.length) : null;

export const tokenMatches = (header: string | undefined, token: string): boolean => {
  const value = bearerValue(header);
  return value !== null && secretEquals(value, token);
};
