import { NEWS_FEED } from "../../contract/types";
import type { FeedProvider, RawFeed, Settings } from "../../contract/types";
import { readBoundedText } from "./bounded-body";

type Deps = { settings(): Settings["news"]; fetch: typeof fetch };

const isHttps = (url: string): boolean => URL.canParse(url) && new URL(url).protocol === "https:";

const loadFeed = async (deps: Deps, url: string): Promise<RawFeed | null> => {
  try {
    const response = await deps.fetch(url, { signal: AbortSignal.timeout(NEWS_FEED.fetchTimeoutMs), redirect: "error" });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const body = await readBoundedText(response, NEWS_FEED.maxBytes);
    return body.ok ? { url, xml: body.value } : null;
  } catch {
    return null;
  }
};

export const createRssFetcher = (deps: Deps): FeedProvider<readonly RawFeed[]> => {
  const load = async (): ReturnType<FeedProvider<readonly RawFeed[]>["fetch"]> => {
    const { feedUrls } = deps.settings();
    if (feedUrls.length === 0) return { ok: false, code: "feed-not-configured" };
    const feeds = await Promise.all(feedUrls.filter(isHttps).map((url) => loadFeed(deps, url)));
    const loaded = feeds.flatMap((feed) => (feed === null ? [] : [feed]));
    return loaded.length === 0 ? { ok: false, code: "feed-network" } : { ok: true, value: loaded };
  };
  return { fetch: load };
};
