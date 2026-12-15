import { FALL_ROTATION, FIXED_LINES, ORCA_LINES, TAP_ROTATION, TEMPLATE_LINES } from "../../contract/types";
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

const panelOpenLine = (panel: PanelId, store: StoreData, weather: WeatherView | null): ResolvedLine => {
  switch (panel) {
    case "weather":
      return weatherLine(weather);
    case "schedule":
      return templateLine("open-schedule", { count: String(countOpenSchedule(store)) });
    case "tasks":
    case "news":
    case "requests":
    case "notices":
    case "login":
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

const requestLine = (
  id: "request-created" | "request-replied",
  requestId: string,
  store: StoreData,
): ResolvedLine => {
  const request = store.requests.find((item) => item.id === requestId);
  return request === undefined ? fixedLine(MISSING_TARGET_LINE_ID) : templateLine(id, { title: request.title });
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
    case "fall":
      return fixedLine(rotate(FALL_ROTATION, context.fallIndex));
    case "panel-open":
      return panelOpenLine(trigger.panel, context.store, context.weather);
    case "news-reaction":
      return newsReactionLine(trigger.newsId, context.store);
    case "request-created":
    case "request-replied":
      return requestLine(trigger.kind, trigger.requestId, context.store);
    case "notice":
      return noticeLine(trigger.noticeId, context.store);
    case "question-asked":
    case "chat-replied":
    case "login-claimed":
      return fixedLine(trigger.kind);
  }
};
