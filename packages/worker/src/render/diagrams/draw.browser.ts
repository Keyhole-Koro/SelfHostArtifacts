/**
 * Draws a diagram, by day and by night at once. This runs in the sandbox only, for the libraries come from elsewhere: in
 * a page that is written in Markdown (../doc/doc.browser.ts), and in the frame that draws for our own screens
 * (frame.browser.ts).
 */
import type { Asked, Drawn, Language } from "../../ui/diagrams.ts";
import { chart } from "./chart.browser.ts";
import { DAY, NIGHT } from "./colours.ts";
import { drawing } from "./drawing.browser.ts";
import { mermaid } from "./mermaid.browser.ts";
import { clean, type Drawer, short, sizeIn, textOf, WrongText } from "./picture.browser.ts";
import { sketch } from "./sketch.browser.ts";

/** What reads the text in each language. It gives nothing when its library cannot be had. */
const READERS: Record<Language, (asked: Asked) => Promise<Drawer | undefined>> = {
  mermaid,
  "vega-lite": chart,
  svg: drawing,
  sketch,
};

/** The smallest that words may be where there is little room, as anywhere on the site (--t1 in ui/style/tokens.css), */
const SMALLEST = 11;
/** and how much of that is enough where the diagram would be cut just before its edge otherwise. */
const NEARLY = 0.9;

export async function draw(asked: Asked): Promise<Drawn> {
  try {
    const drawer = await READERS[asked.language](asked);
    if (!drawer) return undefined;
    const [day, night] = [await drawer(DAY), await drawer(NIGHT)];
    const { width, height } = sizeIn(day.svg);
    const readable = Math.max(1, Math.floor(width * Math.min(1, SMALLEST / day.smallest)));
    const least = readable * NEARLY < asked.width ? Math.min(readable, asked.width) : readable;
    return { day: textOf(day.svg), night: textOf(night.svg), width, height, least, name: short(clean(day.name)) };
  } catch (error) {
    // Safari gives every error a line, which is one of our script.
    return { fault: short((error as Error).message), line: error instanceof WrongText ? error.line : 0 };
  }
}
