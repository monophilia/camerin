import { ORCA_CLI } from "../../contract/types";
import type {
  Clock,
  OrcaCliAgent,
  OrcaCliBot,
  OrcaCliChat,
  OrcaCliPort,
  OrcaCliTranscript,
  OrcaCliWork,
  OrcaMirror,
  OrcaQuestion,
  PresenceMode,
  Scheduler,
  Settings,
  StoreData,
} from "../../contract/types";
import { buildMirror } from "./orca-mirror";
import type { StoreService } from "./store-service";

export interface OrcaCliAnnounce {
  questionAsked(questionId: string): void;
  needsYou(question: OrcaQuestion): void;
  chatReplied(chatId: string): void;
}

export interface OrcaCliSyncPorts {
  readonly cli: OrcaCliPort;
  readonly store: Pick<StoreService, "snapshot" | "internal">;
  readonly link: { setCliOk(ok: boolean): void };
  readonly announce: OrcaCliAnnounce;
  readonly clock: Clock;
  readonly scheduler: Scheduler;
  linkChanged(): void;
  mode(): PresenceMode;
  watchedChats(): readonly string[];
  settings(): Settings["orca"];
}

export interface OrcaCliSync {
  start(): void;
  stop(): void;
  syncOnce(): Promise<boolean>;
  watchChat(chatId: string | null): void;
  presenceChanged(): void;
  settingsChanged(): void;
  notifySent(chatId: string): void;
}

type SlowRead = {
  readonly bot: string;
  readonly chats: readonly OrcaCliChat[] | null;
  readonly work: readonly OrcaCliWork[] | null;
  readonly agents: readonly OrcaCliAgent[];
};

type Transcript = { readonly chatId: string; readonly transcript: OrcaCliTranscript };

type Poll = { readonly cancel: () => void };

const noop = (): void => undefined;

const isCliQuestion = (question: OrcaQuestion): boolean => question.id.startsWith(ORCA_CLI.questionIdPrefix);

const chooseBot = (bots: readonly OrcaCliBot[], configured: string): string | null => {
  if (configured === "") return bots[0]?.name ?? null;
  return bots.some((bot) => bot.name === configured) ? configured : null;
};

const messagesOf = (store: StoreData, chatId: string): StoreData["orca"]["messages"] =>
  store.orca.messages.filter((message) => message.chatId === chatId);

const isNewReply = (previous: StoreData["orca"]["messages"], current: StoreData["orca"]["messages"], readBefore: boolean): boolean => {
  const last = current.at(-1);
  if (last === undefined || last.role !== "bot") return false;
  const prior = previous.at(-1);
  if (prior === undefined) return readBefore;
  return prior.role !== "bot" || prior.text !== last.text || current.length > previous.length;
};

const firstPerItem = (questions: readonly OrcaQuestion[]): readonly OrcaQuestion[] =>
  questions.filter(
    (question, index) => question.itemNumber === null || questions.findIndex((other) => other.itemNumber === question.itemNumber) === index,
  );

const transcriptMirror = (store: StoreData, found: Transcript): OrcaMirror => ({
  items: store.orca.items,
  questions: store.orca.questions.filter(isCliQuestion),
  tasks: null,
  chats: null,
  transcripts: buildMirror({ items: [], work: null, chats: null, agents: [], transcripts: [found] }).transcripts,
});

export const createOrcaCliSync = (ports: OrcaCliSyncPorts): OrcaCliSync => {
  const { cli, store, announce } = ports;
  const stoppedRef = { current: false };
  const watchedRef: { current: string | null } = { current: null };
  const lastModeRef: { current: PresenceMode } = { current: ports.mode() };
  const botRef: { current: string | null } = { current: null };
  const settingsGenRef = { current: 0 };
  const slowDoneGenRef = { current: -1 };
  const sinceSlowRef = { current: 0 };
  const timerRef = { current: noop };
  const queueRef: { current: Promise<void> } = { current: Promise.resolve() };
  const queuedRef: { current: Promise<boolean> | null } = { current: null };
  const pollsRef: { current: ReadonlyMap<string, Poll> } = { current: new Map() };
  const readChatsRef: { current: ReadonlySet<string> } = { current: new Set() };
  const unannouncedRef: { current: ReadonlySet<string> } = { current: new Set() };

  const exclusive = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queueRef.current.then(task);
    queueRef.current = run.then(noop, noop);
    return run;
  };

  const cancelTimer = (): void => {
    timerRef.current();
    timerRef.current = noop;
  };

  const readSlow = async (): Promise<SlowRead | null> => {
    const bots = await cli.listBots();
    if (!bots.ok) return null;
    const bot = chooseBot(bots.value, ports.settings().botName);
    if (bot === null) return null;
    const chats = await cli.listChats(bot);
    const work = await cli.listWork(bot);
    const agents = await cli.listAgents();
    return {
      bot,
      chats: chats.ok && agents.ok ? chats.value : null,
      work: work.ok ? work.value : null,
      agents: agents.ok ? agents.value : [],
    };
  };

  const homeIdOf = (slow: SlowRead | null, current: StoreData): string | null => {
    const chats = slow?.chats ?? null;
    return chats === null
      ? (current.orca.chats.find((chat) => chat.isHome)?.id ?? null)
      : (chats.find((chat) => chat.home && !chat.closed)?.id ?? null);
  };

  const readTranscripts = async (chatIds: readonly string[]): Promise<readonly Transcript[]> => {
    const [chatId, ...rest] = chatIds;
    if (chatId === undefined) return [];
    const read = await cli.readChat(chatId, ORCA_CLI.readLimit);
    const others = await readTranscripts(rest);
    return read.ok ? [{ chatId, transcript: read.value }, ...others] : others;
  };

  const announceQuestions = (before: StoreData, after: StoreData): void => {
    const known = new Set(before.orca.questions.map((question) => question.id));
    const fresh = after.orca.questions.filter((question) => isCliQuestion(question) && !question.answered && !known.has(question.id));
    const [first] = fresh;
    if (first === undefined) return;
    announce.questionAsked(first.id);
    for (const question of firstPerItem(fresh)) announce.needsYou(question);
  };

  const replied = (before: StoreData, after: StoreData, { chatId, transcript }: Transcript): boolean => {
    const current = messagesOf(after, chatId);
    const fresh = isNewReply(messagesOf(before, chatId), current, readChatsRef.current.has(chatId));
    readChatsRef.current = new Set([...readChatsRef.current, chatId]);
    if (transcript.state === "working") {
      unannouncedRef.current = fresh ? new Set([...unannouncedRef.current, chatId]) : unannouncedRef.current;
      return false;
    }
    const held = unannouncedRef.current.has(chatId);
    unannouncedRef.current = new Set([...unannouncedRef.current].filter((id) => id !== chatId));
    return fresh || (held && current.at(-1)?.role === "bot");
  };

  const announceChanges = (before: StoreData, after: StoreData, reads: readonly Transcript[]): void => {
    announceQuestions(before, after);
    for (const read of reads) {
      if (replied(before, after, read)) announce.chatReplied(read.chatId);
    }
  };

  const reflect = async (mirrorOf: (before: StoreData) => OrcaMirror, reads: readonly Transcript[]): Promise<boolean> => {
    const before = store.snapshot();
    const applied = await store.internal({ op: "orca.mirror", mirror: mirrorOf(before) });
    if (!applied.ok) return false;
    announceChanges(before, applied.value, reads);
    return true;
  };

  const chatIdsToRead = (home: string | null): readonly string[] => {
    if (ports.mode() === "hidden") return [];
    const wanted = [home, watchedRef.current, ...ports.watchedChats()].filter((id): id is string => id !== null);
    return [...new Set(wanted)];
  };

  const slowDue = (): boolean => slowDoneGenRef.current !== settingsGenRef.current || sinceSlowRef.current >= ORCA_CLI.slowEvery - 1;

  const gather = async (): Promise<boolean> => {
    const generation = settingsGenRef.current;
    const slowWanted = slowDue();
    const slow = slowWanted ? await readSlow() : null;
    if (slowWanted && slow === null) return false;
    const bot = slow?.bot ?? botRef.current;
    if (bot === null) return false;
    const items = await cli.listItems(bot);
    if (!items.ok) return false;
    const transcripts = await readTranscripts(chatIdsToRead(homeIdOf(slow, store.snapshot())));
    const mirror = buildMirror({
      items: items.value,
      work: slow?.work ?? null,
      chats: slow?.chats ?? null,
      agents: slow?.agents ?? [],
      transcripts,
    });
    const reflected = await reflect(() => mirror, transcripts);
    if (!reflected) return false;
    if (slow === null) {
      sinceSlowRef.current = sinceSlowRef.current + 1;
      return true;
    }
    botRef.current = slow.bot;
    slowDoneGenRef.current = generation;
    sinceSlowRef.current = 0;
    return true;
  };

  const scheduleNext = (): void => {
    cancelTimer();
    const interval = ports.mode() === "hidden" ? ORCA_CLI.hiddenIntervalMs : ORCA_CLI.visibleIntervalMs;
    timerRef.current = ports.scheduler.after(interval, () => {
      timerRef.current = noop;
      void requestSync();
    });
  };

  const runSync = async (): Promise<boolean> => {
    if (stoppedRef.current) return false;
    const succeeded = await gather().catch(() => false);
    if (stoppedRef.current) return succeeded;
    ports.link.setCliOk(succeeded);
    ports.linkChanged();
    scheduleNext();
    return succeeded;
  };

  const requestSync = (): Promise<boolean> => {
    if (stoppedRef.current) return Promise.resolve(false);
    if (queuedRef.current !== null) return queuedRef.current;
    const run = exclusive(async () => {
      queuedRef.current = null;
      return runSync();
    });
    queuedRef.current = run;
    return run;
  };

  const syncNow = (): void => {
    cancelTimer();
    void requestSync();
  };

  const pollOnce = async (chatId: string, sentAt: number): Promise<boolean> => {
    const expired = (): boolean => ports.clock.now() - sentAt >= ORCA_CLI.replyPollMaxMs;
    if (ports.mode() === "hidden") return expired();
    const read = await cli.readChat(chatId, ORCA_CLI.readLimit);
    const found: Transcript | null = read.ok ? { chatId, transcript: read.value } : null;
    if (found !== null) await reflect((before) => transcriptMirror(before, found), [found]);
    const answered = read.ok && read.value.state !== "working" && read.value.entries.at(-1)?.role === "assistant";
    return answered || expired();
  };

  const stopPoll = (chatId: string): void => {
    pollsRef.current.get(chatId)?.cancel();
    pollsRef.current = new Map([...pollsRef.current].filter(([id]) => id !== chatId));
  };

  const startPoll = (chatId: string): void => {
    stopPoll(chatId);
    const sentAt = ports.clock.now();
    const cancelRef = { current: noop };
    const poll: Poll = { cancel: () => cancelRef.current() };
    pollsRef.current = new Map([...pollsRef.current, [chatId, poll]]);
    const arm = (): void => {
      const wait = Math.min(ORCA_CLI.replyPollMs, ORCA_CLI.replyPollMaxMs - (ports.clock.now() - sentAt));
      cancelRef.current = ports.scheduler.after(wait, () => {
        void tick();
      });
    };
    const tick = async (): Promise<void> => {
      const finished = await exclusive(async () => (pollsRef.current.get(chatId) === poll ? pollOnce(chatId, sentAt) : true)).catch(() => true);
      if (pollsRef.current.get(chatId) !== poll) return;
      if (finished) {
        stopPoll(chatId);
        return;
      }
      arm();
    };
    arm();
  };

  return {
    start: () => {
      void requestSync();
    },
    stop: () => {
      stoppedRef.current = true;
      cancelTimer();
      for (const chatId of [...pollsRef.current.keys()]) stopPoll(chatId);
    },
    syncOnce: requestSync,
    watchChat: (chatId) => {
      watchedRef.current = chatId;
    },
    presenceChanged: () => {
      const before = lastModeRef.current;
      lastModeRef.current = ports.mode();
      if (before === "hidden" && lastModeRef.current !== "hidden") syncNow();
    },
    settingsChanged: () => {
      settingsGenRef.current = settingsGenRef.current + 1;
      syncNow();
    },
    notifySent: (chatId) => {
      if (!stoppedRef.current) startPoll(chatId);
    },
  };
};
