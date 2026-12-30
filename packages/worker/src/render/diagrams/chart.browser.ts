/**
 * Charts from data, in Vega-Lite. The text is JSON, and says what is shown by what: months from left to right, the sum by
 * the height of a bar. The library makes the axes, the scales and the legend. How it all looks is the site's own.
 */
import { type Asked, fileNamed } from "../../ui/diagrams.ts";
import { all } from "../../ui/dom.browser.ts";
import { isJapanese } from "../../ui/lang.ts";
import { textOf } from "../frame/file.browser.ts";
import { coloursOf, DAY, type Palette } from "./colours.ts";
import { load } from "./load.browser.ts";
import { type Drawer, giveColours, nameIn, sizeIn, svgIn, WrongText } from "./picture.browser.ts";
import { type Loader, type Logger, VEGA, VEGA_LITE, type Vega, type VegaLite } from "./vega.ts";

declare global {
  interface Window {
    vega?: Vega;
    vegaLite?: VegaLite;
  }
}

/** The words at the axes and in the legend, and those above the chart: what it says, and more about that. */
const LABEL = 12;
const TITLE = 15;
const SUBTITLE = 13;

/** What depends on how much room there is, and on what is in the chart. */
interface Shape {
  /** How wide a plot is that has no width of its own, */
  plot: number;
  /** and what each thing has in it where they stand side by side. */
  step: number;
  /** How the names of these stand under it. */
  angle: number;
  /** Whether something stands above the plots already, where the title of their height would be. */
  hasHeads: boolean;
}

export async function chart(asked: Asked): Promise<Drawer | undefined> {
  if (!(await load(VEGA, VEGA_LITE))) return undefined;
  const { width: room, font, source, files } = asked;
  const spec = inJson(source);
  const [widthOf, name] = [measure(font), nameOf(spec)];
  spec["title"] = foldedTitle(spec["title"], widthOf, room - 4);
  const draw = (palette: Palette, shape: Shape) => run(spec, configOf(asked, palette, shape), files);

  const shape: Shape = { plot: room, step: 40, angle: 0, hasHeads: false };
  shape.hasHeads = all(".role-column-header", await draw(DAY, shape)).length > 0;
  // What stands beside the plots stays as wide as it is, whatever they are. So two widths tell how wide they can be.
  const least = sizeIn(await draw(DAY, shape)).width;
  const more = sizeIn(await draw(DAY, { ...shape, plot: 2 * shape.plot, step: 2 * shape.step })).width;
  const times = more > least ? 1 + (room - least) / (more - least) : 2;
  shape.plot = Math.max(140, Math.floor(times * shape.plot));
  shape.step = between(14, times * shape.step, 64);
  // Where names have no room side by side they lean on each other, and where even that is too much, they stand upright.
  if (collide(await draw(DAY, shape), widthOf)) shape.angle = shape.step < 1.6 * LABEL ? -90 : -40;
  return async (palette) => {
    const svg = await draw(palette, shape);
    if (source.includes("var(--")) giveColours(svg, palette);
    return { svg, smallest: LABEL - 1, name: name || nameIn(svg, "[class*=-title] text") };
  };
}

const between = (least: number, one: number, most: number) => Math.min(most, Math.max(least, one));

/** The text as JSON. What a browser says of a mistake ends with the place, in words of its own. */
function inJson(source: string): Record<string, unknown> {
  let spec: unknown;
  try {
    spec = JSON.parse(source);
  } catch (error) {
    const { message } = error as Error;
    const line = Number(/line (\d+)/.exec(message)?.[1] ?? 0);
    throw new WrongText(message.replace(/ (in JSON )?at (position|line) \d.*$/s, ""), line);
  }
  if (!spec || typeof spec !== "object") throw new WrongText("A chart in Vega-Lite is an object: { … }");
  // These say how it looks.
  const { config, background, padding, ...rest } = spec as Record<string, unknown>;
  return rest;
}

/** Draws it once. Nothing in it comes from elsewhere but the files of the page. */
async function run(spec: object, config: object, files: string | undefined): Promise<Element> {
  const [vega, vegaLite] = [window.vega!, window.vegaLite!];
  let missing: string | undefined;
  const loader: Loader = {
    async load(address) {
      const file = fileNamed(address, files);
      const text = file && (await textOf(file).catch(() => undefined));
      if (text === undefined) missing = address;
      return text ?? "";
    },
    sanitize: async () => ({ href: "" }),
  };
  const view = new vega.View(vega.parse(compiled(vegaLite, spec, config)), {
    renderer: "none",
    loader,
    logger: SILENT,
  });
  const drawn = svgIn(await view.toSVG());
  for (const [side, pixels] of Object.entries(sizeIn(drawn))) drawn.setAttribute(side, `${Math.round(pixels)}`);
  view.finalize();
  if (missing !== undefined)
    throw new WrongText(`The data has to stand in the text, or in a file of the page. There is no ${missing}.`);
  if (!all(".role-mark > *", drawn).length)
    throw new WrongText("There is nothing to show. Does the data have all the fields that are named?");
  return drawn;
}

function compiled(vegaLite: VegaLite, spec: object, config: object): object {
  try {
    const { spec: chart } = vegaLite.compile(spec, { config, logger: SILENT });
    return "locale" in config ? inJapanese(chart) : chart;
  } catch (error) {
    // It repeats the whole text, and where it has not thought of a mistake, it stumbles.
    const { message } = error as Error;
    if (error instanceof TypeError) throw new WrongText("Vega-Lite does not know a mark, a type or a channel in it.");
    throw new WrongText(message.replace(/Invalid specification .*\. Make sure/s, "Make sure"));
  }
}

const SILENT = Object.fromEntries(
  ["level", "error", "warn", "info", "debug"].map((name) => [name, () => SILENT]),
) as Logger;

/** How wide a text is. */
type Measure = (text: string, size: number, weight?: number) => number;

function measure(font: string): Measure {
  const pen = document.createElement("canvas").getContext("2d")!;
  return (text, size, weight = 400) => {
    pen.font = `${weight} ${size}px ${font}`;
    return pen.measureText(text).width;
  };
}

/** The library writes a title in one line, however long it is. */
function foldedTitle(title: unknown, widthOf: Measure, room: number): unknown {
  const folded = (text: unknown, size: number, weight: number) =>
    typeof text === "string" ? inLines(text, (part) => widthOf(part, size, weight) <= room) : text;
  if (!title) return undefined;
  const { text, subtitle, ...rest } = (Object(title).text ? title : { text: title }) as Record<string, unknown>;
  return {
    frame: "bounds", // It begins where everything else begins, and those of the parts over their plots.
    ...rest,
    text: folded(text, TITLE, 600),
    ...(subtitle !== undefined && { subtitle: folded(subtitle, SUBTITLE, 400) }),
  };
}

function inLines(text: string, fits: (line: string) => boolean): string[] {
  const words = new Intl.Segmenter(isJapanese(text) ? "ja" : "en", { granularity: "word" }).segment(text);
  const lines = [""];
  for (const { segment, isWordLike } of words) {
    // What ends a sentence stays with its last word.
    if (isWordLike && lines.at(-1) && !fits(lines.at(-1) + segment)) lines.push("");
    lines.push(lines.pop() + segment);
  }
  return lines.map((line) => line.trim());
}

/** Whether names that stand side by side under a chart run into each other. */
function collide(drawn: Element, widthOf: Measure): boolean {
  return all<Element>(".role-axis-label", drawn).some((axis) => {
    const names = all<Element>("text", axis).flatMap((text) => {
      const [, x, y] = /^translate\(([-\d.]+),([-\d.]+)\)$/.exec(text.getAttribute("transform") ?? "") ?? [];
      if (text.getAttribute("opacity") === "0" || x === undefined) return [];
      return { x: Number(x), y, half: widthOf(text.textContent, LABEL) / 2 };
    });
    return names.some(({ x, y, half }, i) => {
      const next = names[i + 1];
      return next?.y === y && Math.abs(next!.x - x) < half + next!.half + 6;
    });
  });
}

function nameOf(spec: Record<string, unknown>): string {
  const { title, description } = spec;
  const { text = Object(title) === title ? undefined : title, subtitle } = Object(title) as Record<string, unknown>;
  const lines = [text, subtitle, description].map((one) => [one].flat().join(" "));
  return lines.filter(Boolean).join(", ");
}

/** In a Japanese chart, days and months are written as in Japan: their names, */
const DAYS = [..."日月火水木金土"];
const MONTHS = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);
const NAMES = {
  dateTime: "%Y年%-m月%-d日 %-H:%M",
  date: "%Y年%-m月%-d日",
  time: "%-H:%M",
  periods: ["午前", "午後"],
  days: DAYS.map((day) => `${day}曜日`),
  shortDays: DAYS,
  months: MONTHS,
  shortMonths: MONTHS,
};
/** and their order, for which the library has no setting. So this is changed in what it has made of a chart: */
const DATES = { "%b %d, %Y": "%Y年%-m月%-d日", "%b %Y ": "%Y年%-m月" };
/** for each mark at an axis of time, what is new with it. */
const TIMES = { year: "%Y年", quarter: "%-m月", month: "%-m月", week: "%-m/%-d", date: "%-m/%-d", hours: "%-H時" };

function inJapanese(chart: object): object {
  let text = JSON.stringify(chart);
  for (const [theirs, ours] of Object.entries(DATES)) text = text.replaceAll(theirs, ours);
  const times = new Set<unknown>();
  JSON.parse(text, (_, one) => {
    if (one?.type === "time" || one?.type === "utc") times.add(one.name);
    return one;
  });
  const isPlain = (one: Record<string, unknown> | null) => one?.["orient"] && times.has(one["scale"]) && !one["format"];
  return JSON.parse(text, (_, one) => (isPlain(one) ? { ...one, format: { ...TIMES, minutes: "%-H:%M" } } : one));
}

function configOf({ width: room, font, source }: Asked, palette: Palette, shape: Shape): object {
  const { paper, fill2, line2, ink, ink2, series, isNight } = palette;
  const { plot, step, angle, hasHeads } = shape;
  const [ramp, diverging] = (["ramp", "diverging"] as const).map((name) => {
    const scheme = `${name}-${isNight ? "night" : "day"}`;
    window.vega!.scheme(scheme, window.vega!.interpolateColors(palette[name], "lab"));
    return { scheme };
  });
  const words = { labelColor: ink2, titleColor: ink2, labelFontSize: LABEL, titleFontSize: LABEL };
  const isNarrow = room < 520;
  return {
    background: null,
    padding: { top: 4, bottom: 2, left: 0, right: 2 }, // The library cuts the letters at the edge.
    font,
    aria: false,
    ...(isJapanese(source) && { locale: { time: NAMES } }),
    view: {
      stroke: null,
      continuousWidth: plot,
      discreteWidth: { step },
      continuousHeight: between(200, Math.round(room * 0.42), 320),
      discreteHeight: { step: 30 },
    },
    title: {
      anchor: "start",
      color: ink,
      fontSize: TITLE,
      fontWeight: 600,
      lineHeight: 21,
      offset: 14,
      subtitleColor: ink2,
      subtitleFontSize: SUBTITLE,
      subtitleLineHeight: 19,
      subtitlePadding: 5,
    },
    axis: { ...words, titleFontWeight: 400, domainColor: line2, tickColor: line2, gridColor: fill2, labelPadding: 6 },
    axisQuantitative: { domain: false, ticks: false, tickCount: 5 },
    axisDiscrete: { ticks: false },
    axisXTemporal: { grid: false, tickCount: Math.max(3, Math.round(plot / 90)) },
    axisXDiscrete: { labelAngle: angle, labelOverlap: false },
    axisYDiscrete: { domain: false },
    // Above the axis one reads it without turning the head.
    axisY: hasHeads ? {} : { titleAngle: 0, titleAlign: "left", titleBaseline: "bottom", titleX: 0, titleY: -10 },
    legend: {
      ...words,
      labelColor: ink,
      titleFontWeight: 400,
      symbolStrokeWidth: 2,
      rowPadding: 6,
      columnPadding: 20,
      orient: isNarrow ? "bottom" : "right",
      ...(isNarrow && { columns: 2 }),
    },
    header: { ...words, labelColor: ink, labelFontWeight: 600, titleFontWeight: 400 },
    // Of things that have an order, the first one has to be seen, too.
    range: { category: coloursOf(palette), ramp, heatmap: ramp, ordinal: { ...ramp, extent: [0.33, 1] }, diverging },
    mark: { color: series[0] },
    line: { strokeWidth: 2, strokeCap: "round", strokeJoin: "round" },
    trail: { strokeCap: "round" },
    point: { size: 70, filled: true, opacity: 1, stroke: paper, strokeWidth: 1 },
    circle: { size: 70, opacity: 1, stroke: paper, strokeWidth: 1 },
    tick: { opacity: 1 },
    bar: { cornerRadiusEnd: 3, discreteBandSize: { band: 0.7 } },
    rect: { stroke: paper, strokeWidth: 1 },
    arc: { stroke: paper, strokeWidth: 2 },
    rule: { color: ink2, strokeWidth: 1.5 },
    text: { color: ink, fontSize: LABEL },
  };
}
