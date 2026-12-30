/** What comes of a diagram in any language: a picture, or why there is none. */
import { all } from "../../ui/dom.browser.ts";
import { type Palette, tokensOf } from "./colours.ts";

/** The size of the words in a diagram, in pixels. */
export const SIZE = 14;

export interface Picture {
  /** The picture, which has its size in pixels as `width` and `height`. */
  svg: Element;
  /** The size of the smallest words in it, in pixels. */
  smallest: number;
  /** What it is called, or the words in it. */
  name: string;
}

/** Draws one diagram in the colours of the day or of the night. */
export type Drawer = (palette: Palette) => Promise<Picture>;

/** For a text that describes no diagram: what is wrong with it, and in which line. 0 is no line. */
export class WrongText extends Error {
  readonly line: number;
  constructor(message: string, line = 0) {
    super(message);
    this.line = line;
  }
}

/** Makes a part of a picture, or a picture: shape("rect", { x: 0, y: 0, width: 20, height: 10 }). */
export function shape<Tag extends keyof SVGElementTagNameMap>(
  tag: Tag,
  attributes: Record<string, string | number> = {},
): SVGElementTagNameMap[Tag] {
  const made = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, `${value}`);
  return made;
}

/** So long is a name that one hears, or a line that says what is wrong. */
const LONGEST = 300;
export const short = (text: string): string => (text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text);

/** Without the signs for which a picture has no place. What somebody copies from a terminal can have some. */
export const clean = (text: string): string =>
  text.replace(/[^\t\n\r\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/gu, "");

export const textOf = (svg: Element): string => clean(new XMLSerializer().serializeToString(svg));
export function svgIn(text: string): SVGSVGElement {
  const { documentElement } = new DOMParser().parseFromString(clean(text), "image/svg+xml");
  return documentElement as unknown as SVGSVGElement;
}

/** The size that a picture says it has. */
export const sizeIn = (svg: Element) => ({
  width: Number(svg.getAttribute("width")),
  height: Number(svg.getAttribute("height")),
});

/** The colours that its text can name. Its own styles come after them. */
export function giveColours(svg: Element, palette: Palette): void {
  const style = shape("style");
  style.textContent = `:root { ${tokensOf(palette)} }`;
  svg.prepend(style);
}

/** The size of the smallest words, where each has its own as an attribute. */
export function smallestIn(svg: Element): number {
  const sizes = [svg, ...all("[font-size]", svg)].map((one) => Number.parseFloat(one.getAttribute("font-size") ?? ""));
  return Math.min(SIZE, ...sizes.filter((size) => size > 0));
}

/** What a picture is called and what it says about itself (<title>, <desc>), or the words in it. */
export function nameIn(svg: Element, words = "text"): string {
  const textsOf = (selector: string) =>
    all<Element>(selector, svg).map((text) =>
      // Each line of a text is an element of its own.
      [...text.childNodes]
        .map(({ textContent }) => textContent)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    );
  const called = textsOf(":scope > :is(title, desc)");
  return [...new Set(called.length ? called : textsOf(words))].filter(Boolean).join(", ");
}
