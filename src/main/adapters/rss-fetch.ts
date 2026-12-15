import { NEWS_FEED } from "../../contract/types";
import type { FeedProvider, RawFeed, Settings } from "../../contract/types";
import { readBoundedText } from "./bounded-body";

type Deps = { settings(): Settings["news"]; fetch: typeof fetch };

const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES: readonly number[] = [301, 302, 303, 307, 308];

const isHttps = (url: string): boolean => URL.canParse(url) && new URL(url).protocol === "https:";

const redirectTarget = (response: Response, from: string): string | null => {
  const location = response.headers.get("location");
  if (location === null || !URL.canParse(location, from)) return null;
  const target = new URL(location, from).href;
  return isHttps(target) ? target : null;
};

const requestFollowing = async (deps: Deps, url: string, signal: AbortSignal, redirectsLeft: number): Promise<Response | null> => {
  const response = await deps.fetch(url, { signal, redirect: "manual" });
  if (!REDIRECT_STATUSES.includes(response.status)) return response;
  await response.body?.cancel();
  const target = redirectTarget(response, url);
  return target === null || redirectsLeft === 0 ? null : requestFollowing(deps, target, signal, redirectsLeft - 1);
};

const loadFeed = async (deps: Deps, url: string): Promise<RawFeed | null> => {
  try {
    const response = await requestFollowing(deps, url, AbortSignal.timeout(NEWS_FEED.fetchTimeoutMs), MAX_REDIRECTS);
    if (response === null) return null;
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
