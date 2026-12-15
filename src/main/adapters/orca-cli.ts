import { execFile } from "node:child_process";
import { ORCA_CLI, ORCA_CLI_COMMANDS } from "../../contract/types";
import type {
  Json,
  OrcaCliAgent,
  OrcaCliBot,
  OrcaCliChat,
  OrcaCliDecision,
  OrcaCliEntry,
  OrcaCliFailure,
  OrcaCliItem,
  OrcaCliPort,
  OrcaCliQuestion,
  OrcaCliReply,
  OrcaCliTranscript,
  OrcaCliWork,
  Result,
} from "../../contract/types";
import { type Guard, isBoolean, isFiniteNumber, isText, listOf, literal, nullable, oneOf, shape } from "../../shared/guards/primitives";

export type OrcaCliDeps = { readonly binPath: () => string; readonly env: NodeJS.ProcessEnv };

export type OrcaCliLimits = { readonly commandTimeoutMs: number; readonly maxStdoutBytes: number };

type RawQuestion = {
  readonly eventId: string;
  readonly text: string;
  readonly gist: string;
  readonly decisions?: readonly OrcaCliDecision[];
};

type RawItem = {
  readonly number: number;
  readonly title: string;
  readonly description: string | null;
  readonly doneMeans: string | null;
  readonly status: string;
  readonly chat: { readonly id: string } | null;
  readonly question: RawQuestion | null;
  readonly updatedAt: number;
};

type RawMessage = { readonly kind: "message"; readonly role: OrcaCliEntry["role"]; readonly text: string };

type Placeholders = Readonly<Record<string, string>>;

const FAILED: Result<never, OrcaCliFailure> = { ok: false, code: "orca-cli-failed" };
const BAD_OUTPUT: Result<never, OrcaCliFailure> = { ok: false, code: "orca-cli-bad-output" };
const SENT: Result<true, OrcaCliFailure> = { ok: true, value: true };
const PLACEHOLDER = /\{(\w+)\}/g;
const ROLES = ["user", "assistant"] as const;

const isBot = shape<OrcaCliBot>({ name: isText, paused: isBoolean });
const isChat = shape<OrcaCliChat>({
  id: isText,
  title: nullable(isText),
  lastActivityAt: isFiniteNumber,
  lastAsked: nullable(isText),
  lastSaid: nullable(isText),
  home: isBoolean,
  closed: isBoolean,
});
const isReply = shape<OrcaCliReply>({ label: isText, recommended: isBoolean });
const isDecisions = listOf(shape<OrcaCliDecision>({ question: isText, replies: listOf(isReply) }));
const isQuestionHead = shape<Omit<RawQuestion, "decisions">>({ eventId: isText, text: isText, gist: isText });
const isQuestion: Guard<RawQuestion> = (value): value is RawQuestion =>
  isQuestionHead(value) && (!Object.hasOwn(value, "decisions") || isDecisions(Reflect.get(value, "decisions")));
const isItem = shape<RawItem>({
  number: isFiniteNumber,
  title: isText,
  description: nullable(isText),
  doneMeans: nullable(isText),
  status: isText,
  chat: nullable(shape<{ readonly id: string }>({ id: isText })),
  question: nullable(isQuestion),
  updatedAt: isFiniteNumber,
});
const isWork = shape<OrcaCliWork>({ id: isText, title: isText, agent: nullable(isText), state: isText, startedAt: isFiniteNumber });
const isAgent = shape<OrcaCliAgent>({ orcaSessionId: isText, kind: isText, state: isText });
const isMessage = shape<RawMessage>({ kind: literal("message"), role: oneOf(ROLES), text: isText });
const isMessageHead = shape<Omit<RawMessage, "text">>({ kind: literal("message"), role: oneOf(ROLES) });
const isEntries: Guard<readonly Json[]> = (value): value is readonly Json[] =>
  Array.isArray(value) && value.every((entry) => isMessage(entry) || !isMessageHead(entry));
const isEnvelope = shape<{ readonly ok: boolean }>({ ok: isBoolean });

const isBots = shape<{ readonly bots: readonly OrcaCliBot[] }>({ bots: listOf(isBot) });
const isChats = shape<{ readonly chats: readonly OrcaCliChat[] }>({ chats: listOf(isChat) });
const isItems = shape<{ readonly items: readonly RawItem[] }>({ items: listOf(isItem) });
const isWorks = shape<{ readonly items: readonly OrcaCliWork[] }>({ items: listOf(isWork) });
const isAgents = shape<{ readonly agents: readonly OrcaCliAgent[] }>({ agents: listOf(isAgent) });
const isTranscript = shape<{ readonly state: string | null; readonly entries: readonly Json[] }>({ state: nullable(isText), entries: isEntries });
const isSendReceipt = shape<{ readonly status: string }>({ status: isText });

const toBot = ({ name, paused }: OrcaCliBot): OrcaCliBot => ({ name, paused });

const toChat = (chat: OrcaCliChat): OrcaCliChat => ({
  id: chat.id,
  title: chat.title,
  lastActivityAt: chat.lastActivityAt,
  lastAsked: chat.lastAsked,
  lastSaid: chat.lastSaid,
  home: chat.home,
  closed: chat.closed,
});

const toQuestion = (question: RawQuestion): OrcaCliQuestion => ({
  eventId: question.eventId,
  text: question.text,
  gist: question.gist,
  decisions: (question.decisions ?? []).map((decision) => ({
    question: decision.question,
    replies: decision.replies.map(({ label, recommended }) => ({ label, recommended })),
  })),
});

const toItem = (item: RawItem): OrcaCliItem => ({
  number: item.number,
  title: item.title,
  description: item.description,
  doneMeans: item.doneMeans,
  status: item.status,
  chatId: item.chat === null ? null : item.chat.id,
  question: item.question === null ? null : toQuestion(item.question),
  updatedAt: item.updatedAt,
});

const toWork = (work: OrcaCliWork): OrcaCliWork => ({ id: work.id, title: work.title, agent: work.agent, state: work.state, startedAt: work.startedAt });

const toAgent = ({ orcaSessionId, kind, state }: OrcaCliAgent): OrcaCliAgent => ({ orcaSessionId, kind, state });

const fill = (template: readonly string[], values: Placeholders): string[] =>
  template.map((token) => token.replace(PLACEHOLDER, (placeholder, key: string) => values[key] ?? placeholder));

const childEnv = (env: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(
    ORCA_CLI.envKeys.flatMap((key): [string, string][] => {
      const value = env[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );

const failureOf = (error: Error): OrcaCliFailure => {
  const code = Reflect.get(error, "code");
  if (code === "ENOENT" || code === "ENOTDIR") return "orca-cli-missing";
  if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return "orca-cli-too-large";
  return Reflect.get(error, "killed") === true ? "orca-cli-timeout" : "orca-cli-failed";
};

const parseJson = (text: string): Result<Json, OrcaCliFailure> => {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return BAD_OUTPUT;
  }
};

export const createOrcaCli = (deps: OrcaCliDeps, limits: OrcaCliLimits = ORCA_CLI): OrcaCliPort => {
  const run = (template: readonly string[], values: Placeholders): Promise<Result<string, OrcaCliFailure>> =>
    new Promise((resolve) => {
      try {
        execFile(
          deps.binPath(),
          fill(template, values),
          {
            shell: false,
            env: childEnv(deps.env),
            timeout: limits.commandTimeoutMs,
            maxBuffer: limits.maxStdoutBytes,
            killSignal: "SIGKILL",
            encoding: "utf8",
            windowsHide: true,
          },
          (error, stdout) => resolve(error === null ? { ok: true, value: stdout } : { ok: false, code: failureOf(error) }),
        );
      } catch (thrown) {
        resolve(thrown instanceof Error ? { ok: false, code: failureOf(thrown) } : FAILED);
      }
    });

  const call = async <R, T>(
    template: readonly string[],
    values: Placeholders,
    isResult: Guard<R>,
    pick: (result: R) => T,
  ): Promise<Result<T, OrcaCliFailure>> => {
    const output = await run(template, values);
    if (!output.ok) return output;
    const parsed = parseJson(output.value);
    if (!parsed.ok) return parsed;
    if (!isEnvelope(parsed.value)) return BAD_OUTPUT;
    if (!parsed.value.ok) return FAILED;
    const isBody = shape<{ readonly result: R }>({ result: isResult });
    return isBody(parsed.value) ? { ok: true, value: pick(parsed.value.result) } : BAD_OUTPUT;
  };

  return {
    listBots: () => call(ORCA_CLI_COMMANDS.listBots, {}, isBots, ({ bots }) => bots.map(toBot)),
    listChats: (bot) => call(ORCA_CLI_COMMANDS.listChats, { bot }, isChats, ({ chats }) => chats.map(toChat)),
    listItems: (bot) => call(ORCA_CLI_COMMANDS.listItems, { bot }, isItems, ({ items }) => items.map(toItem)),
    listWork: (bot) => call(ORCA_CLI_COMMANDS.listWork, { bot }, isWorks, ({ items }) => items.map(toWork)),
    listAgents: () => call(ORCA_CLI_COMMANDS.listAgents, {}, isAgents, ({ agents }) => agents.map(toAgent)),
    readChat: (chatId, limit): Promise<Result<OrcaCliTranscript, OrcaCliFailure>> =>
      call(ORCA_CLI_COMMANDS.readChat, { session: `${ORCA_CLI.sessionIdPrefix}${chatId}`, limit: String(limit) }, isTranscript, ({ state, entries }) => ({
        state,
        entries: entries.filter(isMessage).map(({ role, text }) => ({ role, text })),
      })),
    sendChat: async (chatId, text) => {
      const sent = await call(ORCA_CLI_COMMANDS.sendChat, { session: `${ORCA_CLI.sessionIdPrefix}${chatId}`, text }, isSendReceipt, ({ status }) => status === "accepted");
      if (!sent.ok) return sent;
      return sent.value ? SENT : FAILED;
    },
  };
};
