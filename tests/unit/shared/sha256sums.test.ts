import { describe, expect, it } from "vitest";
import { IRODORI_RUNTIMES } from "../../../src/contract/types";
import { hasSumsLine } from "../../../src/shared/sha256sums";

const runtime = IRODORI_RUNTIMES["darwin-arm64"];

const releaseSums = [
  { sha256: "47bf6dcc0fce2e5f8943b97f279d3f672eec37d04445ba0a7440b48826f9f9f4", asset: "speech-0.18.1-linux-x64-cpu.zip" },
  { sha256: "2116abbd2a85f762a8003906d60fe28d4f1acaa27dec7d563399063e7bf6c5f8", asset: "speech-0.18.1-linux-x64-vulkan.zip" },
  { sha256: runtime.sha256, asset: runtime.asset },
  { sha256: "73b0fe3e5458592362e060ca8120797cfddcc632b1a48b5ffd8357f4d3ad717f", asset: "speech-0.18.1-wasm.zip" },
  { sha256: IRODORI_RUNTIMES["win32-x64"].sha256, asset: IRODORI_RUNTIMES["win32-x64"].asset },
] as const;

const sumsOf = (lines: readonly string[]): string => `${lines.join("\n")}\n`;

const sums = sumsOf(releaseSums.map((entry) => `${entry.sha256}  ${entry.asset}`));

const lastCharChanged = (sha256: string): string => `${sha256.slice(0, -1)}${sha256.endsWith("0") ? "1" : "0"}`;

describe("SHA256SUMS の行の照合", () => {
  it("ts-sums-line: 実物と同じ形の SHA256SUMS（5 行、空白 2 つ、LF）から、名前と SHA-256 が合う行を見つける", () => {
    expect(hasSumsLine(sums, runtime.sha256, runtime.asset)).toBe(true);
    expect(releaseSums.map((entry) => hasSumsLine(sums, entry.sha256, entry.asset))).toEqual(releaseSums.map(() => true));
  });

  it("ts-sums-mismatch: SHA-256 が 1 文字違う、名前が別のファイル、空白が 1 つ、行の前後に空白が在る、大文字の 16 進のどれでも見つからない", () => {
    const { sha256, asset } = runtime;
    const mismatches = [
      sumsOf([`${lastCharChanged(sha256)}  ${asset}`]),
      sumsOf([`${sha256}  speech-0.18.1-wasm.zip`]),
      sumsOf([`${sha256} ${asset}`]),
      sumsOf([` ${sha256}  ${asset}`]),
      sumsOf([`${sha256}  ${asset} `]),
      sumsOf([`${sha256.toUpperCase()}  ${asset}`]),
    ];
    expect(mismatches.filter((body) => hasSumsLine(body, sha256, asset))).toEqual([]);
  });

  it("SHA-256 と名前のどちらかが別の行に在るだけでは見つからない", () => {
    const { sha256, asset } = runtime;
    const crossed = sumsOf([`${sha256}  speech-0.18.1-wasm.zip`, `${lastCharChanged(sha256)}  ${asset}`]);
    expect(hasSumsLine(crossed, sha256, asset)).toBe(false);
  });
});
