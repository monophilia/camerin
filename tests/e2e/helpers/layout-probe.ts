import type { Page } from "@playwright/test";

export type Rect = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
};

export type Named = readonly [string, Rect | null];

export const EPSILON_PX = 0.5;

const SETTLE_INTERVAL_MS = 100;
const SETTLE_MAX_READS = 30;

export const rectsOf = (page: Page, selector: string): Promise<readonly Rect[]> =>
  page.evaluate(
    (query) =>
      Array.from(document.querySelectorAll(query), (element) => {
        const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
        return { left, right, top, bottom, width, height };
      }),
    selector,
  );

export const rectOf = async (page: Page, selector: string): Promise<Rect | null> => (await rectsOf(page, selector))[0] ?? null;

export const lineCountOf = (page: Page, selector: string): Promise<number> =>
  page.evaluate((query) => {
    const element = document.querySelector(query);
    if (element === null) return 0;
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
  }, selector);

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.left < b.right - EPSILON_PX && b.left < a.right - EPSILON_PX && a.top < b.bottom - EPSILON_PX && b.top < a.bottom - EPSILON_PX;

export const clipTo = (rect: Rect, frame: Rect): Rect | null => {
  const left = Math.max(rect.left, frame.left);
  const right = Math.min(rect.right, frame.right);
  const top = Math.max(rect.top, frame.top);
  const bottom = Math.min(rect.bottom, frame.bottom);
  return right - left > EPSILON_PX && bottom - top > EPSILON_PX ? { left, right, top, bottom, width: right - left, height: bottom - top } : null;
};

export const isInside = (rect: Rect, width: number, height: number): boolean =>
  rect.left >= -EPSILON_PX && rect.top >= -EPSILON_PX && rect.right <= width + EPSILON_PX && rect.bottom <= height + EPSILON_PX;

export const overlapsAmong = (where: string, parts: readonly Named[]): readonly string[] =>
  parts.flatMap(([nameA, rectA], indexA) =>
    parts.flatMap(([nameB, rectB], indexB) =>
      indexA < indexB && rectA !== null && rectB !== null && overlaps(rectA, rectB) ? [`${where}: ${nameA} と ${nameB} が重なる`] : [],
    ),
  );

export const overlapsWith = (where: string, subject: Named, others: readonly Named[]): readonly string[] => {
  const [subjectName, subjectRect] = subject;
  return others.flatMap(([name, rect]) =>
    subjectRect !== null && rect !== null && overlaps(subjectRect, rect) ? [`${where}: ${subjectName} が ${name} と重なる`] : [],
  );
};

export const outsideViewport =(where: string, parts: readonly Named[], width: number, height: number): readonly string[] =>
  parts.flatMap(([name, rect]) => (rect !== null && !isInside(rect, width, height) ? [`${where}: ${name} が画面の外へ出る`] : []));

export const settled = async <T>(page: Page, probe: () => Promise<T>, reads = 0): Promise<T> => {
  const before = JSON.stringify(await probe());
  await page.waitForTimeout(SETTLE_INTERVAL_MS);
  const latest = await probe();
  if (JSON.stringify(latest) === before) return latest;
  if (reads >= SETTLE_MAX_READS) throw new Error("配置が落ち着かない");
  return settled(page, probe, reads + 1);
};
