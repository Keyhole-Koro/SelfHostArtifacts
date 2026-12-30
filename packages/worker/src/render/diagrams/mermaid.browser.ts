/** Flows, plans, mind maps and the like, in Mermaid: the text says what there is, and the library finds a place for it. */
import type { Asked } from "../../ui/diagrams.ts";
import { make } from "../../ui/dom.browser.ts";
import { type Palette, themeOf } from "./colours.ts";
import { load } from "./load.browser.ts";
import { MERMAID, type Mermaid, type MermaidError } from "./mermaid.ts";
import { type Drawer, nameIn, SIZE, smallestIn, svgIn, WrongText } from "./picture.browser.ts";

declare global {
  interface Window {
    mermaid?: Mermaid;
  }
}

export async function mermaid(asked: Asked): Promise<Drawer | undefined> {
  if (!(await load(MERMAID))) return undefined;
  return async (palette) => {
    const options = { availableWidth: asked.width, config: configOf(asked, palette) };
    const { svg } = await window.mermaid!.render("diagram", asked.source, options).catch(isWrong);
    const picture = svgIn(svg);
    trim(picture);
    return { svg: picture, smallest: smallestIn(picture), name: nameIn(picture) };
  };
}

/** Room for the lines at the edge, which are half outside of what they go around. */
const EDGE = 3;

/** Each kind has its own margins, and some very wide ones. Without them all begin where the text around them begins. */
function trim(svg: SVGSVGElement): void {
  const unseen = make("div");
  unseen.style.cssText = "position: absolute; visibility: hidden";
  unseen.attachShadow({ mode: "open" }).append(svg); // where its styles reach nothing else
  svg.removeAttribute("viewBox"); // So a unit of it is a pixel, however little room it has here.
  document.body.append(unseen);
  const box = svg.getBBox();
  unseen.remove();
  const [width, height] = [box.width, box.height].map((size) => Math.ceil(size) + 2 * EDGE);
  svg.setAttribute("viewBox", `${box.x - EDGE} ${box.y - EDGE} ${width} ${height}`);
  // It fills whatever is around it, and as a picture it needs a size of its own.
  for (const [side, size] of Object.entries({ width, height })) svg.setAttribute(side, `${size}`);
}

function isWrong(error: MermaidError): never {
  const { message, shortMessage = message, line = 0 } = error;
  throw new WrongText(shortMessage, line);
}

/** How it looks is the site's own, whatever the text says. */
const OURS = ["theme", "themeVariables", "themeCSS", "darkMode", "fontFamily", "look"];

function configOf({ source, width, font }: Asked, palette: Palette): object {
  const chart = Math.min(700, Math.max(440, width));
  const landscape = { width: chart, height: Math.round(chart * 0.7) };
  // The lines in it have the colours that are the ground of words elsewhere.
  const inRadar = /^\s*radar-beta\b/m.test(source) && { cScale: palette.series };
  return {
    securityLevel: "strict",
    secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges", "suppressErrorRendering", ...OURS],
    // The same drawing in both, and each knows the colours of some kinds of diagrams that have no names for theirs.
    theme: palette.isNight ? "classic-dark" : "base",
    darkMode: palette.isNight,
    themeVariables: { fontSize: `${SIZE}px`, ...themeOf(palette), ...inRadar },
    fontFamily: font,
    output: { cssVariables: false }, // which a picture could not see
    limits: { maxOutputLength: 1_000_000 },
    // By itself the library makes all of these for a wide page.
    flowchart: { minNodeWidth: 0, wrappingWidth: 200 },
    sequence: { width: 96, height: 44, actorMargin: 24, diagramMarginX: 0, diagramMarginY: 0 },
    journey: { width: 110, taskMargin: 16, leftMargin: 90, actorColours: palette.series },
    timeline: { leftMargin: 40 },
    gantt: { useWidth: Math.max(640, width), axisFormat: "%m/%d" },
    pie: { legendPosition: width < 500 ? "bottom" : "right" },
    c4: { c4ShapeInRow: 3, c4BoundaryInRow: 1 },
    packet: { bitWidth: 26 },
    treemap: { nodeWidth: chart / 10, nodeHeight: chart / 20 }, // for ten of them side by side, and one upon another
    radar: { width: 400, height: 400, marginTop: 36, marginBottom: 36, marginLeft: 80, marginRight: 80 },
    xyChart: landscape,
    sankey: { ...landscape, labelStyle: "outlined" },
    cynefin: landscape,
    "wardley-beta": landscape,
  };
}
