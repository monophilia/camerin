import { QUESTION_STATES, QUESTION_TRANSITIONS, REQUEST_STATES, REQUEST_TRANSITIONS } from "../../contract/types";
import type {
  OrcaQuestion,
  QuestionEvent,
  QuestionState,
  RequestEvent,
  RequestItem,
  Result,
  StoreFailure,
} from "../../contract/types";
import { oneOf } from "../../shared/guards/primitives";

type Stepped<T> = Result<readonly T[], StoreFailure>;

const isQuestionState = oneOf(QUESTION_STATES);
const isRequestState = oneOf(REQUEST_STATES);

export const questionStateOf = (question: OrcaQuestion | undefined): QuestionState =>
  question === undefined ? "absent" : question.answered ? "answered" : "unanswered";

const gather = <T>(items: readonly T[], visit: (item: T) => Stepped<T>): Stepped<T> =>
  items.reduce<Stepped<T>>(
    (acc, item) => {
      if (!acc.ok) return acc;
      const visited = visit(item);
      return visited.ok ? { ok: true, value: [...acc.value, ...visited.value] } : visited;
    },
    { ok: true, value: [] },
  );

export const stepQuestions = (
  questions: readonly OrcaQuestion[],
  matches: (question: OrcaQuestion) => boolean,
  event: QuestionEvent,
): Stepped<OrcaQuestion> => {
  const whenAbsent = QUESTION_TRANSITIONS.absent[event];
  if (!isQuestionState(whenAbsent) && !questions.some(matches)) return { ok: false, code: whenAbsent };
  return gather(questions, (question) => {
    if (!matches(question)) return { ok: true, value: [question] };
    const next = QUESTION_TRANSITIONS[questionStateOf(question)][event];
    if (!isQuestionState(next)) return { ok: false, code: next };
    return { ok: true, value: next === "absent" ? [] : [{ ...question, answered: next === "answered" }] };
  });
};

export const stepRequests = (
  requests: readonly RequestItem[],
  id: string,
  event: RequestEvent,
  edit: (request: RequestItem) => Result<RequestItem, StoreFailure>,
): Stepped<RequestItem> => {
  const whenAbsent = REQUEST_TRANSITIONS.absent[event];
  if (!isRequestState(whenAbsent) && !requests.some((request) => request.id === id)) return { ok: false, code: whenAbsent };
  return gather(requests, (request) => {
    if (request.id !== id) return { ok: true, value: [request] };
    const next = REQUEST_TRANSITIONS[request.status][event];
    if (!isRequestState(next)) return { ok: false, code: next };
    if (next === "absent") return { ok: true, value: [] };
    const edited = edit(request);
    return edited.ok ? { ok: true, value: [{ ...edited.value, status: next }] } : edited;
  });
};
