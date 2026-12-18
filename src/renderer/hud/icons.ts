import type { PanelId, WeatherIcon } from "../../contract/types";

type IconName = PanelId | WeatherIcon | "menu" | "close" | "refresh" | "send" | "check" | "voice-on" | "voice-off" | "pane-collapse" | "pane-expand";
type Shape = readonly [tag: "path" | "circle" | "line", attributes: Readonly<Record<string, string>>];

const SVG_NS = "http://www.w3.org/2000/svg";
const CLOUD_TOP = "M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242";

const path = (d: string): Shape => ["path", { d }];
const circle = (cx: number, cy: number, r: number, filled = false): Shape => [
  "circle",
  filled ? { cx: String(cx), cy: String(cy), r: String(r), fill: "currentColor" } : { cx: String(cx), cy: String(cy), r: String(r) },
];
const line = (x1: number, y1: number, x2: number, y2: number): Shape => [
  "line",
  { x1: String(x1), y1: String(y1), x2: String(x2), y2: String(y2) },
];
const box = (x: number, y: number, width: number, height: number, r: number): Shape =>
  path(
    `M${x + r} ${y}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}a${r} ${r} 0 0 1-${r} ${r}` +
      `h-${width - 2 * r}a${r} ${r} 0 0 1-${r}-${r}v-${height - 2 * r}a${r} ${r} 0 0 1 ${r}-${r}Z`,
  );

const SPEAKER = "M11 5L6 9H3v6h3l5 4V5Z";

const SHAPES: Readonly<Record<IconName, readonly Shape[]>> = {
  schedule: [box(3, 5, 18, 16, 2.5), path("M16 3v4M8 3v4M3 10h18M8 14h4M8 17h7")],
  news: [box(3, 4, 18, 16, 2.5), path("M7 9h10M7 13h6M7 16h8")],
  settings: [path("M4 7h16M4 12h16M4 17h16"), circle(9, 7, 2, true), circle(15, 12, 2, true), circle(10, 17, 2, true)],
  tasks: [box(4, 4, 16, 16, 2.5), path("M8 9.5l2 2 4.5-4.5M8 15.5h8")],
  notices: [path("M18 8a6 6 0 0 0-12 0c0 7-3 8.5-3 8.5h18s-3-1.5-3-8.5"), path("M13.7 20a2 2 0 0 1-3.4 0")],
  clear: [circle(12, 12, 4), path("M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41")],
  "mostly-clear": [circle(9, 9, 3.2), path("M9 2.5v1.5M2.5 9H4M4.6 4.6l1.1 1.1M13.4 4.6l-1.1 1.1"), path("M20 19h-8.5a3.2 3.2 0 1 1 .6-6.34A4.2 4.2 0 0 1 20 19Z")],
  "partly-cloudy": [
    path("M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41"),
    path("M15.947 12.65a4 4 0 0 0-5.925-4.128"),
    path("M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"),
  ],
  cloudy: [path("M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z")],
  fog: [path(CLOUD_TOP), path("M16 17H7M17 21H9")],
  drizzle: [path(CLOUD_TOP), path("M8 19v1M8 14v1M16 19v1M16 14v1M12 21v1M12 16v1")],
  rain: [path(CLOUD_TOP), path("M16 14v6M8 14v6M12 16v6")],
  snow: [path(CLOUD_TOP), path("M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01")],
  showers: [path(CLOUD_TOP), path("M7.5 16l-1.5 4M12.5 16l-1.5 4M17.5 16l-1.5 4")],
  "snow-showers": [path(CLOUD_TOP), path("M8 16.5v4M6.3 17.5l3.4 2M6.3 19.5l3.4-2M16 16.5v4M14.3 17.5l3.4 2M14.3 19.5l3.4-2")],
  thunder: [path("M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973"), path("M13 12l-3 5h4l-3 5")],
  unknown: [circle(12, 12, 9), path("M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"), path("M12 17h.01")],
  menu: [line(4, 7, 20, 7), line(4, 12, 16, 12), line(4, 17, 20, 17)],
  close: [line(18, 6, 6, 18), line(6, 6, 18, 18)],
  refresh: [path("M21 12a9 9 0 1 1-3-6.7L21 8"), path("M21 3v5h-5")],
  chat: [path("M21 14a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"), path("M8 9h8M8 12.5h5")],
  todo: [box(3, 5, 6, 6, 1.5), path("M3 17l2 2 4-4M13 6h8M13 12h8M13 18h8")],
  send: [
    path("M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11Z"),
    path("M21.854 2.147L10.914 13.086"),
  ],
  check: [path("M20 6L9 17l-5-5")],
  "voice-on": [path(SPEAKER), path("M15.5 8.5a5 5 0 0 1 0 7"), path("M18.5 5.5a9 9 0 0 1 0 13")],
  "voice-off": [path(SPEAKER), line(16, 9, 22, 15), line(22, 9, 16, 15)],
  "pane-collapse": [path("M15 6l-6 6 6 6")],
  "pane-expand": [path("M9 6l6 6-6 6")],
};

const SVG_ATTRIBUTES: Readonly<Record<string, string>> = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.9",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
  "aria-hidden": "true",
};

export const createIcon = (doc: Document, name: IconName): SVGSVGElement => {
  const svg = doc.createElementNS(SVG_NS, "svg");
  for (const [attribute, value] of Object.entries(SVG_ATTRIBUTES)) svg.setAttribute(attribute, value);
  for (const [tag, attributes] of SHAPES[name]) {
    const shape = doc.createElementNS(SVG_NS, tag);
    for (const [attribute, value] of Object.entries(attributes)) shape.setAttribute(attribute, value);
    svg.append(shape);
  }
  return svg;
};
