import { describe, expect, it } from "vitest";
import { normalizePostal } from "../../../src/shared/postal";

describe("郵便番号の正規化", () => {
  it("ts-postal-normalize: 「100-0001」と全角の「１００－０００１」は、どちらも 1000001 になる", () => {
    expect([normalizePostal("100-0001"), normalizePostal("１００－０００１")]).toEqual([
      { ok: true, value: "1000001" },
      { ok: true, value: "1000001" },
    ]);
  });

  it("数字の前後と間の空白・記号は除かれる", () => {
    expect([normalizePostal(" 〒100 0001 "), normalizePostal("100ー0001")]).toEqual([
      { ok: true, value: "1000001" },
      { ok: true, value: "1000001" },
    ]);
  });

  it("ts-postal-digits: 数字が 6 桁と 8 桁の入力は postal-invalid、7 桁は通る", () => {
    expect([normalizePostal("100000").ok, normalizePostal("1000001").ok, normalizePostal("10000011").ok]).toEqual([false, true, false]);
  });

  it("桁が合わない入力は、コード postal-invalid で失敗する", () => {
    expect([normalizePostal(""), normalizePostal("ひゃくの0001"), normalizePostal("10000011")]).toEqual([
      { ok: false, code: "postal-invalid" },
      { ok: false, code: "postal-invalid" },
      { ok: false, code: "postal-invalid" },
    ]);
  });
});
