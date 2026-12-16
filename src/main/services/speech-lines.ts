import { FIXED_LINES, ORCA_LINES, TAP_ROTATION, TEMPLATE_LINES } from "../../contract/types";
import type {
  FixedLineId,
  LineContext,
  PanelId,
  ResolvedLine,
  SpeechTrigger,
  StoreData,
  TemplateLineId,
  WeatherView,
} from "../../contract/types";
import { greetingLineId, renderTemplate, rotate } from "../../shared/lines";

const MISSING_TARGET_LINE_ID: FixedLineId = "tap-1";

const isFixedLineId = (id: FixedLineId | TemplateLineId): id is FixedLineId => id in FIXED_LINES;

const fixedLine = (id: FixedLineId): ResolvedLine => ({
  text: FIXED_LINES[id].text,
  expression: FIXED_LINES[id].expression,
  origin: "fixed",
  fixedLineId: id,
});

const templateLine = (id: TemplateLineId, params: Readonly<Record<string, string>>): ResolvedLine => ({
  text: renderTemplate(id, params),
  expression: TEMPLATE_LINES[id].expression,
  origin: "template",
  fixedLineId: null,
});

export const countOpenSchedule = (store: StoreData): number => store.schedule.filter((item) => !item.done).length;

const countOpenTodos = (store: StoreData): number => store.todos.filter((todo) => !todo.done).length;

const countNeedsYou = (store: StoreData): number =>
  store.orca.items.filter((item) => item.status === "needs-you").length;

const rotationLine = (id: FixedLineId | TemplateLineId, store: StoreData): ResolvedLine =>
  isFixedLineId(id)
    ? fixedLine(id)
    : templateLine(id, {
        scheduleOpen: String(countOpenSchedule(store)),
        needsYou: String(countNeedsYou(store)),
      });

const tapLine = (context: LineContext): ResolvedLine => {
  const rotation =
    context.link === "disconnected" ? TAP_ROTATION.filter((id) => !ORCA_LINES.includes(id)) : TAP_ROTATION;
  return rotationLine(rotate(rotation, context.tapIndex), context.store);
};

const weatherLine = (weather: WeatherView | null): ResolvedLine =>
  weather === null
    ? fixedLine("weather-unavailable")
    : templateLine("open-weather", {
        city: weather.city,
        condition: weather.condition,
        tempC: String(weather.tempC),
      });

const panelOpenLine = (panel: PanelId, store: StoreData): ResolvedLine => {
  switch (panel) {
    case "schedule":
      return templateLine("open-schedule", { count: String(countOpenSchedule(store)) });
    case "todo":
      return templateLine("open-todo", { count: String(countOpenTodos(store)) });
    case "tasks":
    case "news":
    case "chat":
    case "notices":
    case "settings": {
      const id: FixedLineId = `open-${panel}`;
      return fixedLine(id);
    }
  }
};

const newsReactionLine = (newsId: string, store: StoreData): ResolvedLine => {
  const news = store.news.find((item) => item.id === newsId);
  if (news === undefined) return fixedLine(MISSING_TARGET_LINE_ID);
  if (news.reactionText === null) return templateLine("news-reaction", { title: news.title });
  return {
    text: news.reactionText,
    expression: TEMPLATE_LINES["news-reaction"].expression,
    origin: "injected",
    fixedLineId: null,
  };
};

const noticeLine = (noticeId: string, store: StoreData): ResolvedLine => {
  const notice = store.orca.notices.find((item) => item.id === noticeId);
  if (notice === undefined) return fixedLine(MISSING_TARGET_LINE_ID);
  const id: TemplateLineId = `notice-${notice.kind}`;
  return templateLine(id, { title: notice.title });
};

export const resolveLine = (trigger: SpeechTrigger, context: LineContext): ResolvedLine => {
  switch (trigger.kind) {
    case "greeting":
      return fixedLine(greetingLineId(context.hour));
    case "tap":
      return tapLine(context);
    case "panel-open":
      return panelOpenLine(trigger.panel, context.store);
    case "weather-open":
      return weatherLine(context.weather);
    case "news-reaction":
      return newsReactionLine(trigger.newsId, context.store);
    case "notice":
      return noticeLine(trigger.noticeId, context.store);
    case "question-asked":
    case "chat-replied":
      return fixedLine(trigger.kind);
    case "voice-test":
      return templateLine("voice-test", {});
  }
};
