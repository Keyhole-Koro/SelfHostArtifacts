/**
 * Pictures that somebody has drawn freely, in SVG: for what no other language has a kind of diagram. The text is the
 * picture. As one it can do nothing (ui/diagrams.browser.ts), so nothing has to be taken out of it.
 */
import type { Asked } from "../../ui/diagrams.ts";
import { all } from "../../ui/dom.browser.ts";
import { DAY } from "./colours.ts";
import { type Drawer, giveColours, nameIn, SIZE, shape, svgIn, textOf, WrongText } from "./picture.browser.ts";

export async function drawing({ source, font }: Asked): Promise<Drawer> {
  // Read as in a page: that forgives what a file of its own would not, such as a "&" or a missing xmlns.
  const { body } = new DOMParser().parseFromString(source, "text/html");
  const svg = body.querySelector("svg");
  if (!svg) throw new WrongText(""); // This one shows how something in a drawing is written.
  const smallest = giveSize(svg) * smallestIn(svg);
  // One that has colours of its own, and none of ours, would be lost on dark paper.
  const isOurs = /var\(--|currentcolor|prefers-color-scheme/i.test(source) || !/\b(fill|stroke|color)\b/.test(source);
  return async (palette) => {
    const drawn = svg.cloneNode(true) as SVGSVGElement;
    const { ink } = isOurs ? palette : DAY;
    // What it says itself counts more.
    for (const [name, value] of Object.entries({ fill: ink, color: ink, "font-family": font, "font-size": `${SIZE}` }))
      if (!drawn.hasAttribute(name)) drawn.setAttribute(name, value);
    giveColours(drawn, isOurs ? palette : DAY);
    if (!isOurs && palette.isNight) drawn.prepend(paperFor(drawn));
    if (!isWellFormed(drawn)) throw new WrongText("A name or a sign in it is not allowed in SVG.");
    return { svg: drawn, smallest, name: nameIn(drawn) };
  };
}

/** The size of the smallest words, in the units of the drawing. What a style in it says of sizes counts for all words. */
function smallestIn(svg: SVGSVGElement): number {
  const styled = all("style", svg).flatMap((style) => [...style.textContent.matchAll(/font-size:\s*([\d.]+)/g)]);
  const sizes = all("text, tspan, foreignObject", svg).map((text) => {
    const { style, attributes } = text.closest<SVGElement>("[font-size], [style*='font-size']") ?? {};
    return Number.parseFloat(style?.fontSize || attributes?.getNamedItem("font-size")?.value || `${SIZE}`);
  });
  return Math.min(...sizes, ...styled.map(([, size]) => Number(size)));
}

/** Gives a drawing its size in pixels, and says how large its own units are then. */
function giveSize(svg: SVGSVGElement): number {
  const pixels = (side: string) => {
    const [, size] = /^\s*([\d.]+)(?:px)?\s*$/.exec(svg.getAttribute(side) ?? "") ?? [];
    return Number(size) || undefined;
  };
  const [, , across, down] = (svg.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  let [width, height] = [pixels("width"), pixels("height")];
  if (across && down) {
    width ??= height ? (height * across) / down : across;
    height ??= (width * down) / across;
  } else if (width && height) {
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  } else {
    throw new WrongText('The drawing says nowhere how large it is, as in <svg viewBox="0 0 640 360">.');
  }
  svg.setAttribute("width", `${Math.ceil(width)}`);
  svg.setAttribute("height", `${Math.ceil(height)}`);
  return across ? width / across : 1;
}

/** A page forgives more than a picture: from a name such as "@click" there would be none. */
function isWellFormed(svg: SVGSVGElement): boolean {
  return !svgIn(textOf(svg)).ownerDocument.querySelector("parsererror");
}

/** White paper under all of it. */
function paperFor(svg: SVGSVGElement): Element {
  const [x, y, width, height] = svg
    .getAttribute("viewBox")!
    .trim()
    .split(/[\s,]+/);
  return shape("rect", { x: x!, y: y!, width: width!, height: height!, fill: DAY.paper });
}
