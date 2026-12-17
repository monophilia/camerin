import { EMPTY_ORCA } from "../../../src/contract/types";
import type { NewsItem, OrcaNotice, StoreData } from "../../../src/contract/types";

export const SPLIT_NEWS: readonly NewsItem[] = [
  {
    id: "e2e-news-older",
    source: "injected",
    title: "駅前に新しいパン屋が開店",
    summary: "朝 7 時から営業し、焼きたての食パンを並べる。",
    url: "https://example.com/news/bakery",
    tag: "街",
    publishedAt: "2026-12-14T09:00:00.000Z",
    reactionText: "行ってみたいですね。",
  },
  {
    id: "e2e-news-newer",
    source: "injected",
    title: "週末は冷え込みが強まる見込み",
    summary: null,
    url: null,
    tag: "天気",
    publishedAt: "2026-12-15T06:30:00.000Z",
    reactionText: null,
  },
];

export const SPLIT_NOTICES: readonly OrcaNotice[] = [
  {
    id: "e2e-notice-older",
    kind: "done",
    title: "ロゴの案をまとめました",
    body: "候補を 3 つに絞りました。",
    itemNumber: 7,
    createdAt: "2026-12-15T08:00:00.000Z",
    read: true,
  },
  {
    id: "e2e-notice-newer",
    kind: "needs-you",
    title: "配色の確認をお願いします",
    body: null,
    itemNumber: null,
    createdAt: "2026-12-15T09:15:00.000Z",
    read: true,
  },
];

export const SPLIT_STORE: Pick<StoreData, "news" | "orca"> = { news: SPLIT_NEWS, orca: { ...EMPTY_ORCA, notices: SPLIT_NOTICES } };

export const SPLIT_OVERFLOW_SPEECH =
  "今日の最新ニュースと Orca からのお知らせを、順番に読み上げながらお伝えしますね。まずは駅前に新しいパン屋さんが開店したという話題です。朝 7 時から営業していて、焼きたての食パンが並ぶそうですよ。それから、週末は冷え込みが強まる見込みなので、お出かけの時は上着を一枚多めに持っていくと安心です。Orca からは、ロゴの案をまとめたという報告と、配色の確認のお願いが届いています。気になる項目があれば、一覧から選んで詳しく見てみてくださいね。";
