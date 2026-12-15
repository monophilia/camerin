import { EMPTY_STORE } from "../../contract/types";
import type {
  Clock,
  OrcaCommand,
  OrcaCommandOutput,
  OutboxEntry,
  Result,
  StoreData,
  StoreFailure,
  StoreInternalOp,
  StoreMutation,
} from "../../contract/types";
import { applyOrcaCommand } from "./orca-sync";
import { ackOutbox, pullOutbox } from "./outbox";
import { applyInternalOp, applyMutation } from "./store-reducer";

export interface StorePorts {
  read(): Promise<Result<StoreData | null, "store-io">>;
  write(store: StoreData): Promise<Result<true, "store-io">>;
  validate(store: StoreData): boolean;
  readonly clock: Clock;
  newId(): string;
}

export interface StoreService {
  load(): Promise<void>;
  snapshot(): StoreData;
  mutate(mutation: StoreMutation): Promise<Result<StoreData, StoreFailure>>;
  internal(op: StoreInternalOp): Promise<Result<StoreData, StoreFailure>>;
  command(command: OrcaCommand): Promise<Result<OrcaCommandOutput, StoreFailure>>;
  pull(limit: number): Promise<Result<readonly OutboxEntry[], StoreFailure>>;
  ack(ids: readonly string[]): Promise<Result<number, StoreFailure>>;
  onChange(listener: (store: StoreData) => void): void;
}

type Listener = (store: StoreData) => void;

type Step<T> = (store: StoreData) => Result<{ readonly store: StoreData; readonly value: T }, StoreFailure>;

const settled = (): void => undefined;

const stored = (applied: Result<StoreData, StoreFailure>): ReturnType<Step<StoreData>> =>
  applied.ok ? { ok: true, value: { store: applied.value, value: applied.value } } : applied;

const outboxChanged = (before: StoreData, after: StoreData): boolean =>
  after.orca.outbox.some((entry, index) => entry.state !== before.orca.outbox[index]?.state);

export const createStoreService = (ports: StorePorts): StoreService => {
  const storeRef: { current: StoreData } = { current: EMPTY_STORE };
  const tailRef: { current: Promise<void> } = { current: Promise.resolve() };
  const listenersRef: { current: readonly Listener[] } = { current: [] };
  const unreadableRef: { current: boolean } = { current: false };

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = tailRef.current.then(task);
    tailRef.current = run.then(settled, settled);
    return run;
  };

  const notify = (store: StoreData): void => {
    for (const listener of listenersRef.current) listener(store);
  };

  const adopt = (read: Result<StoreData | null, "store-io">): void => {
    storeRef.current = read.ok && read.value !== null ? read.value : EMPTY_STORE;
    unreadableRef.current = !read.ok;
  };

  const recover = async (): Promise<boolean> => {
    if (!unreadableRef.current) return true;
    const read = await ports.read();
    if (!read.ok) return false;
    adopt(read);
    notify(storeRef.current);
    return true;
  };

  const transact = <T>(step: Step<T>): Promise<Result<T, StoreFailure>> =>
    enqueue<Result<T, StoreFailure>>(async () => {
      const recovered = await recover();
      if (!recovered) return { ok: false, code: "store-io" };
      const stepped = step(storeRef.current);
      if (!stepped.ok) return stepped;
      const { store, value } = stepped.value;
      if (store === storeRef.current) return { ok: true, value };
      if (!ports.validate(store)) return { ok: false, code: "store-invalid-input" };
      const written = await ports.write(store);
      if (!written.ok) return { ok: false, code: "store-io" };
      storeRef.current = store;
      notify(store);
      return { ok: true, value };
    });

  const now = (): Date => new Date(ports.clock.now());
  const newId = (): string => ports.newId();

  return {
    load: () =>
      enqueue(async () => {
        adopt(await ports.read());
      }),
    snapshot: () => storeRef.current,
    mutate: (mutation) => transact((store) => stored(applyMutation(store, mutation, now(), newId))),
    internal: (op) => transact((store) => stored(applyInternalOp(store, op, now(), newId))),
    command: (command) =>
      transact((store) => {
        const applied = applyOrcaCommand(store, command, now(), newId);
        return applied.ok ? { ok: true, value: { store: applied.value.store, value: applied.value.output } } : applied;
      }),
    pull: (limit) =>
      transact((store) => {
        const pulled = pullOutbox(store, limit);
        return { ok: true, value: { store: outboxChanged(store, pulled.store) ? pulled.store : store, value: pulled.entries } };
      }),
    ack: (ids) =>
      transact((store) => {
        const acked = ackOutbox(store, ids);
        return { ok: true, value: { store: acked.acked === 0 ? store : acked.store, value: acked.acked } };
      }),
    onChange: (listener) => {
      listenersRef.current = [...listenersRef.current, listener];
    },
  };
};
