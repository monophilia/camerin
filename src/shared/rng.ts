export const createRng = (seed: number): (() => number) => {
  const ref = { current: seed >>> 0 };
  return () => {
    ref.current = (ref.current + 0x6d2b79f5) >>> 0;
    const a = Math.imul(ref.current ^ (ref.current >>> 15), ref.current | 1);
    const b = a ^ (a + Math.imul(a ^ (a >>> 7), a | 61));
    return ((b ^ (b >>> 14)) >>> 0) / 4294967296;
  };
};
