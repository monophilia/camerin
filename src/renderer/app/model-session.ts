import { DEFAULT_MODEL, UI_MESSAGES } from "../../contract/types";
import type { ActiveModel, ModelCatalog, ModelEntry, ModelProblem, ModelRef, RelayFailure, Result, StageModelSource } from "../../contract/types";
import { resolveActiveModel, sameModel } from "../../shared/model/active";

type SessionDeps = {
  listModels(): Promise<Result<ModelCatalog, RelayFailure>>;
  load(source: StageModelSource): Promise<boolean>;
  setBackground(url: string): void;
  notify(text: string): void;
  onChange(): void;
  onRecovered(): void;
};

type Phase = "booting" | "running" | "boot-failed";
type ApplyResult = "ok" | "failed" | "superseded" | "deferred";
type Outcome = Exclude<ApplyResult, "deferred">;
type Loaded = { readonly active: ActiveModel; readonly catalog: ModelCatalog | null };
type Remembered = { readonly requested: ModelRef; readonly force: boolean };
type Notified = { readonly problem: ModelProblem; readonly requested: ModelRef };

export type ModelSession = {
  apply(requested: ModelRef, force: boolean): Promise<ApplyResult>;
  refresh(requested: ModelRef): Promise<ApplyResult>;
  phase(): Phase;
  active(): ActiveModel | null;
  catalog(): ModelCatalog | null;
  reloading(): boolean;
};

const settle = async <T>(call: () => Promise<T>, fallback: T): Promise<T> => {
  try {
    return await call();
  } catch {
    return fallback;
  }
};

const invoke = (call: () => void): void => {
  try {
    call();
  } catch {
    return;
  }
};

export const createModelSession = (deps: SessionDeps): ModelSession => {
  const phase: { current: Phase } = { current: "booting" };
  const bootRequested: { current: ModelRef | null } = { current: null };
  const remembered: { current: Remembered | null } = { current: null };
  const ticket = { current: 0 };
  const lastStarted: { current: ModelRef | null } = { current: null };
  const listStale = { current: false };
  const forcing = { current: 0 };
  const active: { current: ActiveModel | null } = { current: null };
  const catalog: { current: ModelCatalog | null } = { current: null };
  const notified: { current: readonly Notified[] } = { current: [] };

  const reloading = (): boolean => phase.current === "booting" || forcing.current > 0;

  const view = () => ({ phase: phase.current, active: active.current, catalog: catalog.current, reloading: reloading() });
  const shown = { current: view() };

  const emit = (): void => {
    const before = shown.current;
    const after = view();
    shown.current = after;
    const unchanged =
      before.phase === after.phase &&
      before.active === after.active &&
      before.catalog === after.catalog &&
      before.reloading === after.reloading;
    if (unchanged) return;
    invoke(() => deps.onChange());
  };

  const loadEntry = (entry: ModelEntry): Promise<boolean> =>
    settle(() => deps.load({ ref: entry.ref, rootUrl: entry.rootUrl }), false);

  const listCatalog = async (): Promise<ModelCatalog | null> => {
    const reply = await deps.listModels();
    return reply.ok ? reply.value : null;
  };

  const attempt = async (requested: ModelRef, mine: number): Promise<Loaded | "failed" | "superseded"> => {
    const fetched = await settle(listCatalog, null);
    if (mine !== ticket.current) return "superseded";
    const wanted = resolveActiveModel(fetched, requested);
    const readWanted = await loadEntry(wanted.entry);
    if (mine !== ticket.current) return "superseded";
    if (readWanted) return { active: wanted, catalog: fetched };
    if (sameModel(wanted.entry.ref, DEFAULT_MODEL)) return "failed";
    const fallback = resolveActiveModel(fetched, DEFAULT_MODEL).entry;
    const readFallback = await loadEntry(fallback);
    if (mine !== ticket.current) return "superseded";
    return readFallback ? { active: { entry: fallback, requested, problem: "model-load-failed" }, catalog: fetched } : "failed";
  };

  const announce = (next: ActiveModel, force: boolean): void => {
    if (next.problem === null) return;
    const { problem, requested } = next;
    const repeated = notified.current.some((pair) => pair.problem === problem && sameModel(pair.requested, requested));
    if (repeated && !force) return;
    notified.current = [...notified.current, { problem, requested }];
    invoke(() => deps.notify(UI_MESSAGES.modelFallback));
  };

  const commit = (loaded: Loaded, force: boolean): void => {
    active.current = loaded.active;
    catalog.current = loaded.catalog;
    invoke(() => deps.setBackground(loaded.active.entry.backgroundUrl));
    announce(loaded.active, force);
    emit();
  };

  const run = async (requested: ModelRef, force: boolean): Promise<Outcome> => {
    ticket.current += 1;
    const mine = ticket.current;
    lastStarted.current = requested;
    listStale.current = false;
    const weight = force ? 1 : 0;
    forcing.current += weight;
    emit();
    const result = await attempt(requested, mine);
    forcing.current -= weight;
    if (result === "failed" || result === "superseded") {
      emit();
      return result;
    }
    commit(result, force);
    return "ok";
  };

  const applyRunning = async (requested: ModelRef, force: boolean): Promise<Outcome> => {
    const unchanged = !force && !listStale.current && lastStarted.current !== null && sameModel(lastStarted.current, requested);
    if (unchanged) return "ok";
    const result = await run(requested, force);
    if (result === "failed") invoke(() => deps.notify(UI_MESSAGES.sceneFailed));
    return result;
  };

  const finishBoot = (result: Outcome, requested: ModelRef): Outcome => {
    const later = remembered.current;
    remembered.current = null;
    if (result === "failed") {
      phase.current = "boot-failed";
      emit();
      return result;
    }
    phase.current = "running";
    emit();
    if (later !== null && (later.force || listStale.current || !sameModel(later.requested, requested))) void apply(later.requested, later.force);
    return result;
  };

  const applyBoot = async (requested: ModelRef, force: boolean): Promise<Outcome> => {
    bootRequested.current = requested;
    return finishBoot(await run(requested, force), requested);
  };

  const applyRetry = async (requested: ModelRef, force: boolean): Promise<Outcome> => {
    const result = await run(requested, force);
    if (result === "failed") invoke(() => deps.notify(UI_MESSAGES.sceneFailed));
    if (result !== "ok") return result;
    phase.current = "running";
    emit();
    invoke(() => deps.onRecovered());
    return result;
  };

  const remember = (requested: ModelRef, force: boolean): "deferred" => {
    remembered.current = { requested, force: force || remembered.current?.force === true };
    return "deferred";
  };

  const apply = (requested: ModelRef, force: boolean): Promise<ApplyResult> => {
    if (phase.current === "boot-failed") return applyRetry(requested, force);
    if (bootRequested.current === null) return applyBoot(requested, force);
    if (phase.current === "booting") return Promise.resolve(remember(requested, force));
    return applyRunning(requested, force);
  };

  const refresh = (requested: ModelRef): Promise<ApplyResult> => {
    listStale.current = true;
    return apply(requested, false);
  };

  return {
    apply,
    refresh,
    phase: () => phase.current,
    active: () => active.current,
    catalog: () => catalog.current,
    reloading,
  };
};
