import { GREETING_HOURS, TEMPLATE_LINES, TTS } from "../contract/types";
import type { FixedLineId, TemplateLineId } from "../contract/types";

const PLACEHOLDER = /\{(\w+)\}/g;

const isHighSurrogate = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;

const isLowSurrogate = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;

export const truncateTail = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const splitsPair = isHighSurrogate(text.charCodeAt(max - 1)) && isLowSurrogate(text.charCodeAt(max));
  return text.slice(0, splitsPair ? max - 1 : max);
};

export const renderTemplate = (id: TemplateLineId, params: Readonly<Record<string, string>>): string => {
  const { template, params: names } = TEMPLATE_LINES[id];
  const valueLimit = Math.floor((TTS.maxTextChars - template.replace(PLACEHOLDER, "").length) / names.length);
  return template.replace(PLACEHOLDER, (_placeholder, name: string) => {
    const value = params[name];
    if (value === undefined) throw new RangeError(`renderTemplate: ${id} に ${name} が渡されていない`);
    return truncateTail(value, valueLimit);
  });
};

export const greetingLineId = (hour: number): FixedLineId => {
  if (hour >= GREETING_HOURS.nightFrom) return "greet-night";
  if (hour >= GREETING_HOURS.dayFrom) return "greet-day";
  if (hour >= GREETING_HOURS.morningFrom) return "greet-morning";
  return "greet-night";
};

export const rotate = <T>(list: readonly T[], index: number): T => {
  const position = index % list.length;
  for (const [i, item] of list.entries()) {
    if (i === position) return item;
  }
  throw new RangeError(`rotate: 長さ ${list.length} の並びに添字 ${index} は無い`);
};
