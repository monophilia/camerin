import { QUESTION_STATES, QUESTION_TRANSITIONS } from "../../contract/types";
import type { OrcaQuestion, QuestionEvent, QuestionState, Result, StoreFailure } from "../../contract/types";
import { oneOf } from "../../shared/guards/primitives";

type Stepped<T> = Result<readonly T[], StoreFailure>;

const isQuestionState = oneOf(QUESTION_STATES);

const questionStateOf = (question: OrcaQuestion | undefined): QuestionState =>
  question === undefined ? "absent" : question.answered ? "answered" : "unanswered";

export const questionTransition = (
  question: OrcaQuestion | undefined,
  event: QuestionEvent,
): Result<QuestionState, StoreFailure> => {
  const next = QUESTION_TRANSITIONS[questionStateOf(question)][event];
  return isQuestionState(next) ? { ok: true, value: next } : { ok: false, code: next };
};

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
  const whenAbsent = questionTransition(undefined, event);
  if (!whenAbsent.ok && !questions.some(matches)) return whenAbsent;
  return gather(questions, (question) => {
    if (!matches(question)) return { ok: true, value: [question] };
    const next = questionTransition(question, event);
    if (!next.ok) return next;
    return { ok: true, value: next.value === "absent" ? [] : [{ ...question, answered: next.value === "answered" }] };
  });
};
