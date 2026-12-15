import { FIELD_CHAR_LIMITS, NEWS_FEED } from "../../contract/types";
import type { RawFeed, RssNewsInput } from "../../contract/types";

const WEB_PROTOCOLS: readonly string[] = ["https:", "http:"];

const isHighSurrogate = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;

const isLowSurrogate = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;

const truncateTail = (text: string, max: number): string => {
  if (text.length <= max) return text;
  const splitsPair = isHighSurrogate(text.charCodeAt(max - 1)) && isLowSurrogate(text.charCodeAt(max));
  return text.slice(0, splitsPair ? max - 1 : max);
};

const childrenNamed = (parent: Element, name: string): readonly Element[] =>
  Array.from(parent.children).filter((child) => child.tagName === name);

const textOf = (element: Element | undefined): string => element?.textContent?.trim() ?? "";

const isWebUrl = (text: string): boolean => {
  try {
    return WEB_PROTOCOLS.includes(new URL(text).protocol);
  } catch {
    return false;
  }
};

const linkOf = (entry: Element): string => {
  const alternate = childrenNamed(entry, "link").find((link) => (link.getAttribute("rel") ?? "alternate") === "alternate");
  return (alternate?.getAttribute("href") ?? alternate?.textContent ?? "").trim();
};

const dateTextOf = (entry: Element): string =>
  ["pubDate", "published", "updated"].map((name) => textOf(childrenNamed(entry, name)[0])).find((text) => text !== "") ?? "";

const toIsoOr = (text: string, fallback: string): string => {
  const time = Date.parse(text);
  return Number.isNaN(time) ? fallback : new Date(time).toISOString();
};

const parseDocument = (xml: string): Document | null => {
  try {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    return doc.getElementsByTagName("parsererror").length > 0 ? null : doc;
  } catch {
    return null;
  }
};

const toInputs = (entry: Element, tag: string, parsedAt: string): readonly RssNewsInput[] => {
  const title = truncateTail(textOf(childrenNamed(entry, "title")[0]), FIELD_CHAR_LIMITS.title);
  const url = linkOf(entry);
  const accepted = title !== "" && url.length <= FIELD_CHAR_LIMITS.url && isWebUrl(url);
  return accepted ? [{ title, url, publishedAt: toIsoOr(dateTextOf(entry), parsedAt), tag }] : [];
};

export const parseFeed = (feed: RawFeed): readonly RssNewsInput[] => {
  const doc = parseDocument(feed.xml);
  if (doc === null) return [];
  const parsedAt = new Date().toISOString();
  const container = doc.getElementsByTagName("channel")[0] ?? doc.documentElement;
  const tag = truncateTail(textOf(childrenNamed(container, "title")[0]), FIELD_CHAR_LIMITS.tag);
  const entries = [...Array.from(doc.getElementsByTagName("item")), ...Array.from(doc.getElementsByTagName("entry"))];
  return entries.flatMap((entry) => toInputs(entry, tag, parsedAt)).slice(0, NEWS_FEED.maxItemsPerFeed);
};
