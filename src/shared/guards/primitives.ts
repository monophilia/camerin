import { FIELD_CHAR_LIMITS } from "../../contract/types";

export type Guard<T> = (value: unknown) => value is T;

type FieldGuards<T> = { readonly [K in keyof T]-?: Guard<T[K]> };

type FieldName = keyof typeof FIELD_CHAR_LIMITS;

const isObject =(value: unknown): value is object => typeof value === "object" && value !== null && !Array.isArray(value);

export const isBoolean: Guard<boolean> = (value): value is boolean => typeof value === "boolean";

export const isFiniteNumber: Guard<number> = (value): value is number => typeof value === "number" && Number.isFinite(value);

export const isText: Guard<string> = (value): value is string => typeof value === "string";

export const literal =
  <const L extends string | number>(expected: L): Guard<L> =>
  (value): value is L =>
    value === expected;

export const oneOf = <const L extends readonly string[]>(members: L): Guard<L[number]> => {
  const known: readonly string[] = members;
  return (value): value is L[number] => typeof value === "string" && known.includes(value);
};

export const limited =
  (field: FieldName): Guard<string> =>
  (value): value is string =>
    typeof value === "string" && value.length <= FIELD_CHAR_LIMITS[field];

export const nullable =
  <T>(guard: Guard<T>): Guard<T | null> =>
  (value): value is T | null =>
    value === null || guard(value);

export const listOf =
  <T>(guard: Guard<T>, max: number = Number.POSITIVE_INFINITY): Guard<readonly T[]> =>
  (value): value is readonly T[] =>
    Array.isArray(value) && value.length <= max && value.every(guard);

export const shape = <T extends object>(fields: FieldGuards<T>): Guard<T> => {
  const entries = Object.entries(fields);
  return (value): value is T =>
    isObject(value) &&
    entries.every(([key, guard]) => typeof guard === "function" && Object.hasOwn(value, key) && guard(Reflect.get(value, key)));
};
