import type { FeedProvider } from "../../contract/types";

type CachedValue<T> = { readonly value: T; readonly at: number };

export const cachedFeed = <T>(provider: FeedProvider<T>, ttlMs: number, clock: () => number): FeedProvider<T> => {
  const cacheRef: { current: CachedValue<T> | null } = { current: null };

  return {
    fetch: async () => {
      const cached = cacheRef.current;
      if (cached !== null && clock() - cached.at <= ttlMs) return { ok: true, value: cached.value };
      const result = await provider.fetch();
      if (result.ok) cacheRef.current = { value: result.value, at: clock() };
      return result;
    },
  };
};
