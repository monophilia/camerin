import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ASSET_PATHS, FIXED_LINES, TTS } from "../src/contract/types";
import type { FixedLineId, Result, VoiceManifest } from "../src/contract/types";

export type PrebuildOptions = { readonly baseUrl: string; readonly styleId: number; readonly assetRoot: string };
export type PrebuildFailure = "engine-unreachable" | "synthesis-failed";

type SynthesizedLine = { readonly lineId: FixedLineId; readonly wav: Uint8Array };

const isFixedLineId = (id: string): id is FixedLineId => Object.hasOwn(FIXED_LINES, id);

const LINE_IDS = Object.keys(FIXED_LINES).filter(isFixedLineId);

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

const endpoint = (baseUrl: string, path: string, params: Readonly<Record<string, string>>): URL =>
  new URL(`${path}?${new URLSearchParams(params).toString()}`, baseUrl);

const engineAnswers = async (baseUrl: string): Promise<boolean> => {
  try {
    const response = await fetch(endpoint(baseUrl, "/version", {}), { signal: AbortSignal.timeout(TTS.requestTimeoutMs) });
    return response.ok;
  } catch {
    return false;
  }
};

const synthesizeLine = async (baseUrl: string, styleId: number, text: string): Promise<Uint8Array | null> => {
  const speaker = String(styleId);
  try {
    const query = await fetch(endpoint(baseUrl, "/audio_query", { text, speaker }), {
      method: "POST",
      signal: AbortSignal.timeout(TTS.requestTimeoutMs),
    });
    if (!query.ok) return null;
    const synthesis = await fetch(endpoint(baseUrl, "/synthesis", { speaker }), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: await query.text(),
      signal: AbortSignal.timeout(TTS.requestTimeoutMs),
    });
    return synthesis.ok ? new Uint8Array(await synthesis.arrayBuffer()) : null;
  } catch {
    return null;
  }
};

export const prebuildVoice = async ({ baseUrl, styleId, assetRoot }: PrebuildOptions): Promise<Result<VoiceManifest, PrebuildFailure>> => {
  if (!(await engineAnswers(baseUrl))) return { ok: false, code: "engine-unreachable" };
  const lines: SynthesizedLine[] = [];
  for (const lineId of LINE_IDS) {
    const wav = await synthesizeLine(baseUrl, styleId, FIXED_LINES[lineId].text);
    if (wav === null) return { ok: false, code: "synthesis-failed" };
    lines.push({ lineId, wav });
  }
  const manifest: VoiceManifest = {
    version: 1,
    engine: "aivis",
    entries: lines.map(({ lineId }) => ({
      lineId,
      textSha256: sha256(FIXED_LINES[lineId].text),
      speakerStyleId: styleId,
      file: `${ASSET_PATHS.voiceDir}${lineId}.wav`,
    })),
  };
  await mkdir(join(assetRoot, ASSET_PATHS.voiceDir), { recursive: true });
  await Promise.all(lines.map(({ lineId, wav }) => writeFile(join(assetRoot, ASSET_PATHS.voiceDir, `${lineId}.wav`), wav)));
  await writeFile(join(assetRoot, ASSET_PATHS.voiceManifest), `${JSON.stringify(manifest, null, 2)}\n`);
  return { ok: true, value: manifest };
};

const main = async (): Promise<number> => {
  const { values } = parseArgs({ args: process.argv.slice(2), options: { style: { type: "string" } } });
  const styleId = Number(values.style);
  if (values.style === undefined || !Number.isInteger(styleId)) {
    console.error("usage: bun scripts/prebuild-voice.ts --style <id>");
    return 1;
  }
  const result = await prebuildVoice({ baseUrl: TTS.aivisBaseUrl, styleId, assetRoot: join(import.meta.dirname, "..", "assets") });
  if (!result.ok) {
    console.error(result.code);
    return 1;
  }
  console.log(`${result.value.entries.length} lines`);
  return 0;
};

if (import.meta.main) process.exit(await main());
