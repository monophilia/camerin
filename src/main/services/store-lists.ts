import { LIST_OVERFLOW, STORE_LIMITS } from "../../contract/types";
import type { ChatMessage, NewsItem, OrcaData, Result, ScheduleItem, StoreData, TodoItem } from "../../contract/types";

type Overflow = (typeof LIST_OVERFLOW)[keyof typeof LIST_OVERFLOW];

export type Bound<T> = {
  readonly limit: number;
  readonly policy: Overflow;
  readonly inScope?: (entry: T) => boolean;
  readonly droppable?: (entry: T) => boolean;
};

export const SCHEDULE_BOUND: Bound<ScheduleItem> = { limit: STORE_LIMITS.schedule, policy: LIST_OVERFLOW.schedule };
export const NEWS_BOUND: Bound<NewsItem> = { limit: STORE_LIMITS.news, policy: LIST_OVERFLOW.news };
export const TODO_BOUND: Bound<TodoItem> = {
  limit: STORE_LIMITS.todos,
  policy: LIST_OVERFLOW.todos,
  droppable: (todo) => todo.done,
};
export const messageBound = (chatId: string): Bound<ChatMessage> => ({
  limit: STORE_LIMITS.messagesPerChat,
  policy: LIST_OVERFLOW.messagesPerChat,
  inScope: (message) => message.chatId === chatId,
});

export const withOrca = (store: StoreData, orca: Partial<OrcaData>): StoreData => ({ ...store, orca: { ...store.orca, ...orca } });

export const outOfRange = (index: number, length: number): boolean => !Number.isInteger(index) || index < 0 || index >= length;

export const exceedsRejectBound = <T>(list: readonly T[], bound: Bound<T>): boolean =>
  bound.policy === "reject" && list.length > bound.limit;

export const appendBounded =<T>(list: readonly T[], item: T, bound: Bound<T>): Result<readonly T[], "store-limit-exceeded"> => {
  const { limit, policy, inScope = () => true, droppable = () => false } = bound;
  if (list.filter(inScope).length < limit) return { ok: true, value: [...list, item] };
  const victim =
    policy === "reject" ? -1 : list.findIndex((entry) => inScope(entry) && (policy === "drop-oldest" || droppable(entry)));
  return victim < 0
    ? { ok: false, code: "store-limit-exceeded" }
    : { ok: true, value: [...list.filter((_, index) => index !== victim), item] };
};
