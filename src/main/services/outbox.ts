import { OUTBOX_TRANSITIONS } from "../../contract/types";
import type { OutboxEntry, StoreData } from "../../contract/types";
import { stepQuestions, stepRequests } from "./lifecycle";
import { withOrca } from "./store-lists";

const isPullable = (entry: OutboxEntry): boolean => OUTBOX_TRANSITIONS[entry.state].pull === "pulled";

const becomesAcked = (entry: OutboxEntry): boolean => entry.state !== "acked" && OUTBOX_TRANSITIONS[entry.state].ack === "acked";

const settleTarget = (store: StoreData, entry: OutboxEntry): StoreData => {
  switch (entry.kind) {
    case "answer": {
      const questions = stepQuestions(
        store.orca.questions,
        (question) => question.id === entry.questionId && question.askedAt === entry.askedAt,
        "ack-answer",
      );
      return questions.ok ? withOrca(store, { questions: questions.value }) : store;
    }
    case "request": {
      const requests = stepRequests(store.requests, entry.requestId, "ack-request", (request) => ({ ok: true, value: request }));
      return requests.ok ? { ...store, requests: requests.value } : store;
    }
    case "message":
      return store;
  }
};

export const pullOutbox = (store: StoreData, limit: number): { store: StoreData; entries: readonly OutboxEntry[] } => {
  const picked = new Set(
    store.orca.outbox
      .filter(isPullable)
      .filter((_, index) => index < limit)
      .map((entry) => entry.id),
  );
  const outbox = store.orca.outbox.map((entry) =>
    picked.has(entry.id) ? { ...entry, state: OUTBOX_TRANSITIONS[entry.state].pull } : entry,
  );
  return { store: withOrca(store, { outbox }), entries: outbox.filter((entry) => picked.has(entry.id)) };
};

export const ackOutbox = (store: StoreData, ids: readonly string[]): { store: StoreData; acked: number } => {
  const wanted = new Set(ids);
  const fresh = store.orca.outbox.filter((entry) => wanted.has(entry.id) && becomesAcked(entry));
  const outbox = store.orca.outbox.map((entry) =>
    wanted.has(entry.id) ? { ...entry, state: OUTBOX_TRANSITIONS[entry.state].ack } : entry,
  );
  return { store: fresh.reduce(settleTarget, withOrca(store, { outbox })), acked: fresh.length };
};
