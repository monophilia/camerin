import { POSTAL } from "../contract/types";
import type { Result } from "../contract/types";

const FULLWIDTH_DIGIT_OFFSET = 0xff10 - 0x30;

const toHalfWidthDigits = (input: string): string =>
  input.replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - FULLWIDTH_DIGIT_OFFSET));

export const normalizePostal = (input: string): Result<string, "postal-invalid"> => {
  const digits = toHalfWidthDigits(input).replace(/\D/g, "");
  return digits.length === POSTAL.digits ? { ok: true, value: digits } : { ok: false, code: "postal-invalid" };
};
