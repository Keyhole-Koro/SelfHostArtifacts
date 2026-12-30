/**
 * Draws what the browser has laid out as a picture: the ground and the edge of each element, its words line by line, its
 * sign, which `data-path` has, and the place for the picture that `data-picture` names. No other style comes into the
 * picture. HTML can stand in a picture as it is, too, but it is laid out there once more, and nobody notices when that
 * comes out differently.
 */
import { make } from "../../ui/dom.browser.ts";
import { shape } from "./picture.browser.ts";

export function trace(root: HTMLElement): SVGSVGElement {
  const { left, top, right, bottom } = rectOf(root);
  const [width, height] = [Math.ceil(right - left), Math.ceil(bottom - top)];
  const { fontFamily } = getComputedStyle(root);
  const svg = shape("svg", { width, height, viewBox: `0 0 ${width} ${height}`, "font-family": fontFamily });

  function draw(element: HTMLElement): void {
    const style = getComputedStyle(element);
    const { path, picture } = element.dataset;
    for (const rect of element.getClientRects()) {
      // Whole pixels, for sharp edges
      const [x, y] = [Math.round(rect.left - left), Math.round(rect.top - top)];
      const [right, bottom] = [Math.round(rect.right - left), Math.round(rect.bottom - top)];
      const place = new DOMRect(x, y, right - x, bottom - y);
      if (picture) svg.append(...pictureIn(place, style, picture, `picture-${svg.childElementCount}`));
      svg.append(...groundIn(place, style));
      if (path) svg.append(shape("path", { ...LINE, d: path, transform: `translate(${x} ${y})`, stroke: style.color }));
    }
    for (const node of element.childNodes) {
      if (!(node instanceof Text)) draw(node as HTMLElement);
      else
        for (const line of linesIn(node)) {
          const text = shape("text", {
            x: line.left - left,
            y: Math.round(line.top - top + ascentOf(style)),
            fill: style.color,
            "font-size": Number.parseFloat(style.fontSize),
            "font-weight": style.fontWeight,
            ...(style.fontFamily !== fontFamily && { "font-family": style.fontFamily }),
          });
          text.textContent = line.words.trimEnd();
          svg.append(text);
        }
    }
  }
  draw(root);
  return svg;
}

const LINE = { fill: "none", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" };

const rectOf = (element: Element) => element.getBoundingClientRect();

/** What an element has under its words. */
function groundIn(place: DOMRect, style: CSSStyleDeclaration): SVGElement[] {
  const { backgroundColor, borderTopColor, borderTopWidth } = style;
  const fill = backgroundColor === "rgba(0, 0, 0, 0)" ? "none" : backgroundColor;
  const edge = Number.parseFloat(borderTopWidth);
  if (fill === "none" && !edge) return [];
  // A line stands on both sides of where it is drawn.
  const d = outlineOf(place, style, edge / 2);
  return [shape("path", { d, fill, ...(edge && { stroke: borderTopColor, "stroke-width": edge }) })];
}

/** A picture fills its place, whatever its own shape is, and has its corners. With an address it would be asked for here. */
function pictureIn(place: DOMRect, style: CSSStyleDeclaration, name: string, id: string): SVGElement[] {
  const { x, y, width, height } = place;
  const corners = shape("clipPath", { id });
  corners.append(shape("path", { d: outlineOf(place, style) }));
  const preserveAspectRatio = "xMidYMid slice";
  return [
    corners,
    shape("image", { "data-picture": name, x, y, width, height, preserveAspectRatio, "clip-path": `url(#${id})` }),
  ];
}

/** The outline of an element with its corners, or a line that is so far inside of it. */
function outlineOf(place: DOMRect, style: CSSStyleDeclaration, inside = 0): string {
  const most = Math.min(place.width, place.height) / 2;
  const [a, b, c, d] = [
    style.borderTopLeftRadius,
    style.borderTopRightRadius,
    style.borderBottomRightRadius,
    style.borderBottomLeftRadius,
  ].map((radius) => Math.max(0, Math.min(Number.parseFloat(radius), most) - inside)) as [
    number,
    number,
    number,
    number,
  ];
  const [left, top] = [place.left + inside, place.top + inside];
  const [right, bottom] = [place.right - inside, place.bottom - inside];
  const turn = (radius: number, x: number, y: number) => (radius ? `A${radius} ${radius} 0 0 1 ${x} ${y}` : "");
  return [
    `M${left + a} ${top}`,
    `H${right - b}${turn(b, right, top + b)}`,
    `V${bottom - c}${turn(c, right - c, bottom)}`,
    `H${left + d}${turn(d, left, bottom - d)}`,
    `V${top + a}${turn(a, left + a, top)}Z`,
  ].join("");
}

/** The lines into which the words are broken, and where each begins. */
function linesIn(text: Text): { words: string; left: number; top: number }[] {
  const lines: { words: string; left: number; top: number }[] = [];
  const range = new Range();
  let at = 0;
  for (const sign of text.data) {
    range.setStart(text, at);
    at += sign.length;
    range.setEnd(text, at);
    const { width, left, top } = range.getBoundingClientRect();
    const line = lines.at(-1);
    if (line && (!width || Math.abs(top - line.top) < 1)) {
      line.words += sign;
      if (width) line.left = Math.min(line.left, left); // Some languages are written to the left.
    } else if (width && sign.trim()) lines.push({ words: sign, left, top });
  }
  return lines;
}

const ascents = new Map<string, number>();

/** How far below their top the line is on which words stand. */
function ascentOf({ fontWeight, fontSize, fontFamily }: CSSStyleDeclaration): number {
  const font = `${fontWeight} ${fontSize} ${fontFamily}`;
  let ascent = ascents.get(font);
  if (ascent === undefined) {
    const foot = make("span");
    foot.style.display = "inline-block"; // An empty one stands on that line.
    const words = make("span", {}, "x");
    const unseen = make("div", {}, words, foot);
    unseen.style.cssText = "position: absolute; visibility: hidden";
    unseen.style.font = font;
    document.body.append(unseen);
    ascent = rectOf(foot).bottom - rectOf(words).top;
    unseen.remove();
    ascents.set(font, ascent);
  }
  return ascent;
}
