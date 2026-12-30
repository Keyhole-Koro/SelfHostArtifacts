/**
 * Draws sketches. sketch.ts says how they are written. The browser finds a place for each part, with the styles in
 * sketch.css and where nobody sees it, and what stands there is copied as a picture (trace.browser.ts).
 */
import type { Asked, Size } from "../../ui/diagrams.ts";
import { all, make } from "../../ui/dom.browser.ts";
import { tokensOf } from "./colours.ts";
import { type Drawer, WrongText } from "./picture.browser.ts";
import look from "./sketch.css?style";
import { HUES, type Hue, type Part, placeIn, saidIn, sketchOf, type Word } from "./sketch.ts";
import { trace } from "./trace.browser.ts";

/** With more letters than this it would take long, and nobody would find anything in it. */
const LONGEST = 20_000;
/** What has less room than this, in pixels, is drawn for so much and moves in its box. */
const NARROWEST = 240;
/** Side by side, no line of words gets less room than this if it needs so much, */
const LINE = 130;
/** and none in a table less than this. */
const CELL = 64;
/** A picture gets no less than this, or than that beside what is said of it, */
const PICTURE = 160;
const BESIDE = 240;
/** and is no higher than this. */
const HIGHEST = 560;
/** One that stands beside words is as high as this at most, and so wide. */
const SMALL = { width: 64, height: 36 };
/** So large is the sign of a mark (.pin in sketch.css). */
const PIN = 26;
/** The size of the smallest words in sketch.css. */
const SMALLEST = 12;

export async function sketch({ source, width, font, pictures = {} }: Asked): Promise<Drawer> {
  if (source.length > LONGEST) throw new WrongText(`It has more than ${LONGEST} letters.`);
  const whole = sketchOf(source);
  if (!whole.parts.length) throw new WrongText("There is nothing in it.");
  const name = saidIn(whole).join(", ");
  return async (palette) => {
    const drawn = block("sketch column", ...partsOf(whole));
    drawn.style.fontFamily = font;
    const unseen = make("div");
    unseen.style.width = `${Math.max(width, NARROWEST)}px`;
    const style = make("style", { textContent: `:host { ${tokensOf(palette)} } ${look}` });
    unseen.attachShadow({ mode: "open" }).append(style, drawn);
    document.body.append(unseen);
    hang(drawn, pictures);
    giveGrounds(drawn);
    arrange(drawn);
    for (const mark of all("[data-place]", drawn)) putMark(mark, pictures);
    for (const shaft of all(".shaft", drawn)) shaft.dataset["path"] = arrowIn(shaft);
    const svg = trace(drawn);
    unseen.remove();
    return { svg, smallest: SMALLEST, name };
  };
}

const block = (className: string, ...inside: (Node | string)[]) => make("div", { className }, ...inside);
const soft = (hue: Hue) => `var(--soft-${HUES.indexOf(hue) + 1})`;
const strong = (hue: Hue) => `var(--series-${HUES.indexOf(hue) + 1})`;
const setColumns = (grid: HTMLElement, columns: number) => grid.style.setProperty("--columns", `${columns}`);

/* ---- Parts ---- */

function partsOf({ parts }: Part): HTMLElement[] {
  const drawn: HTMLElement[] = [];
  for (const part of parts) {
    const before = drawn.at(-1);
    // A mark that says nothing is only on its picture.
    if (part.kind === "mark" && !part.words.length && !part.parts.length) continue;
    if (part.kind !== "arrow") drawn.push(partOf(part));
    // Arrows that follow each other are between the same two parts: there and back.
    else if (before?.className === "arrows") before.append(partOf(part));
    else drawn.push(block("arrows", partOf(part)));
  }
  return drawn;
}

function partOf(part: Part): HTMLElement {
  const { kind, words, parts, hue, columns, sign = "" } = part;
  const inside = partsOf(part);
  const title = words.length ? [line("title", words)] : [];
  switch (kind) {
    case "column":
      return block(kind, ...inside);
    case "row":
      return block("row beside", ...inside);
    case "grid": {
      const grid = block("grid beside", ...inside);
      setColumns(grid, columns ?? Math.min(parts.length, 4));
      return grid;
    }
    case "box": {
      const box = block(kind, ...title, ...inside);
      if (hue) Object.assign(box.style, { background: soft(hue), borderColor: strong(hue) });
      return box;
    }
    case "screen": {
      const head = [...title, ...title.map(() => block("edge"))];
      const [only, ...others] = parts;
      if (only?.kind !== "picture" || others.length) return block(kind, ...head, block("inside", ...inside));
      // It shows nothing but a picture. What that says of it stands outside.
      const [shot, ...notes] = figureOf(only);
      return block("figure", block(kind, ...head, shot!), ...notes);
    }
    case "picture":
      return block("figure", ...figureOf(part));
    case "item":
    case "step":
    case "mark": {
      const lines = block("inside", ...(words.length ? [line("", words)] : []), ...inside);
      // What can be ticked stands in the place of the dot.
      if (["tick", "choice"].includes(words[0]?.kind ?? "")) return lines;
      return block(`${kind} listed`, block("line sign", sign || "•"), lines);
    }
    case "arrow": {
      const shaft = block("shaft");
      shaft.dataset["sign"] = sign;
      if (words.length) inside.unshift(line("", words));
      return block(kind, shaft, ...(inside.length ? [block("label", ...inside)] : []));
    }
    case "table":
      return tableOf(part);
    case "line":
      return block("edge");
    default:
      return line(kind, words);
  }
}

/** A picture with its marks, and what is said of it. */
function figureOf(picture: Part): HTMLElement[] {
  const shot = block("shot", signOf(picture.words[0]!));
  for (const { place, sign = "" } of picture.parts) {
    if (!place) continue;
    const marks = [block("pin", sign)];
    if (place.split(",").length > 2) marks.unshift(block("area", block("")));
    for (const mark of marks) mark.dataset["place"] = place;
    shot.append(...marks);
  }
  const notes = partsOf(picture);
  return [shot, ...(notes.length ? [block("notes", ...notes)] : [])];
}

function tableOf({ table }: Part): HTMLElement {
  const { rows, heads, sides } = table!;
  const drawn = block("table");
  const columns = Math.max(0, ...rows.map(({ length }) => length));
  setColumns(drawn, columns);
  for (const [i, row] of rows.entries()) {
    if (i) drawn.append(block("edge"));
    for (let column = 0; column < columns; column++) {
      const cell = line(i < heads ? "head" : "", row[column] ?? []);
      cell.style.textAlign = sides[column] ?? "left";
      drawn.append(cell);
    }
  }
  return drawn;
}

/* ---- Lines ---- */

/** They take all the room that their line has left. */
const isWide = ({ kind }: Word) => ["space", "field", "bar"].includes(kind);

function line(kind: string, words: Word[]): HTMLElement {
  if (words.some(isWide)) return block(`line spread ${kind}`, ...groupsOf(words));
  // A picture that has the line for itself is a large one.
  const isPicture = words.length === 1 && words[0]!.kind === "picture";
  return block(`line ${kind}${isPicture ? " alone" : ""}`, ...words.map(signOf));
}

/** What stands between two wide ones is one thing. */
function groupsOf(words: Word[]): HTMLElement[] {
  const groups: HTMLElement[] = [];
  let group: HTMLElement | undefined;
  for (const word of words) {
    if (isWide(word)) {
      groups.push(signOf(word));
      group = undefined;
    } else if (group) {
      group.append(signOf(word));
    } else if (word.text.trim() || word.kind !== "text") {
      group = make("span", {}, signOf(word));
      groups.push(group);
    }
  }
  return groups;
}

const TICK = "M2.5 5.8 4.8 8 8.7 3.4";
const HILLS = "M1 1H21V17H1ZM1 14 7 8 12 13 15 10.5 21 15.5M15.5 5.5h.01";

function signOf({ kind, text, hue, file }: Word): HTMLElement {
  const drawn = make("span", { className: kind });
  switch (kind) {
    case "text":
      drawn.className = text.trim() ? "words" : "gap";
      drawn.append(text);
      break;
    case "tick":
    case "choice":
      if (text.trim()) drawn.classList.add("on");
      if (kind === "tick" && text.trim()) drawn.dataset["path"] = TICK;
      break;
    case "bar": {
      const full = block("full");
      full.style.width = `${Math.min(100, Number(text))}%`;
      drawn.append(full);
      break;
    }
    case "picture": {
      const icon = make("i");
      icon.dataset["path"] = HILLS;
      drawn.append(icon, make("span", {}, text));
      if (file) drawn.dataset["file"] = file;
      break;
    }
    case "space":
      break;
    default:
      drawn.append(text);
      if (hue) drawn.style.background = soft(hue);
  }
  return drawn;
}

/* ---- Pictures ---- */

type Sizes = NonNullable<Asked["pictures"]>;

/**
 * Puts those that are there into the places of their signs. A canvas has nothing on it, but it takes as much room as the
 * picture would: its own size, or less, down to the least that it may have.
 */
function hang(sketch: HTMLElement, sizes: Sizes): void {
  for (const sign of all("[data-file]", sketch)) {
    const file = sign.dataset["file"]!;
    const size = sizes[file];
    if (!size) continue;
    const isLarge = sign.matches(".shot > *, .alone > *");
    const picture = make("canvas", {
      className: isLarge ? "photo" : "photo small",
      ...(isLarge ? large : small)(size),
    });
    picture.dataset["picture"] = file;
    sign.replaceWith(picture);
    // What is said of a high one stands beside it, if nothing else would be there.
    const figure = size.height > size.width && picture.closest(".figure:has(> .notes)");
    const isBeside = figure && !figure.closest(":is(.row, .grid) *, :has(> .arrows) > *");
    if (isBeside) figure.classList.add("row", "beside");
    picture.style.minWidth = `${Math.min(isBeside ? BESIDE : PICTURE, picture.width)}px`;
  }
}

function large({ width, height }: Size): Size {
  const scale = Math.min(1, HIGHEST / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
function small({ width, height }: Size): Size {
  const high = Math.min(height, SMALL.height);
  return { width: Math.min(SMALL.width, Math.max(high / 2, Math.round((width * high) / height))), height: high };
}

/** Gives a mark its place on its picture, which has its size now. */
function putMark(mark: HTMLElement, sizes: Sizes): void {
  const picture = mark.parentElement!.firstElementChild as HTMLElement;
  const { offsetWidth: width, offsetHeight: height } = picture;
  const [x, y, wide = 0, high = 0] = placeIn(
    mark.dataset["place"]!,
    sizes[picture.dataset["picture"]!] ?? { width, height },
  );
  const [left, top, right, bottom] = [x! * width, y! * height, (x! + wide) * width, (y! + high) * height];
  if (mark.matches(".area")) {
    Object.assign(mark.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
    });
    return;
  }
  // The sign stands above the place, or above the corner of the part, and has its tip there. Where there is no room above it,
  // it stands below.
  const isBelow = top < PIN;
  const isBefore = left + PIN > width;
  const from = isBelow && bottom + PIN <= height ? bottom : top;
  mark.style.left = `${isBefore ? left - PIN : left}px`;
  mark.style.top = `${isBelow ? from : from - PIN}px`;
  mark.style.setProperty(`border-${isBelow ? "top" : "bottom"}-${isBefore ? "right" : "left"}-radius`, "0");
}

/* ---- Places ---- */

/** What stands in a box has another ground than the box. */
function giveGrounds(sketch: HTMLElement): void {
  for (const box of all(".box", sketch)) {
    const around = box.parentElement!.closest(".box, .screen");
    box.classList.toggle("light", Boolean(around?.matches(".box:not(.light)")));
  }
}

/** Where parts have too little room side by side, they go below each other. */
function arrange(sketch: HTMLElement): void {
  const lines = all(".line", sketch);
  sketch.style.width = "max-content";
  const widths = lines.map((line) => Math.ceil(line.getBoundingClientRect().width));
  sketch.style.width = "";
  for (const [i, line] of lines.entries()) {
    const least = line.matches(":has(> .photo:not(.small))")
      ? PICTURE
      : line.parentElement!.matches(".table")
        ? CELL
        : LINE;
    line.style.minWidth = `${Math.min(least, widths[i]!)}px`;
  }

  sketch.style.maxWidth = "100%";
  for (let tight = tightIn(sketch); tight.length; tight = tightIn(sketch)) {
    sketch.classList.add("tight");
    for (const group of tight) {
      // What is in another one of them has more room when that one has changed.
      if (tight.some((other) => other !== group && other.contains(group))) continue;
      const columns = Number(group.style.getPropertyValue("--columns")) - 1;
      if (columns > 1) setColumns(group, columns);
      else group.classList.remove("beside");
    }
  }
  sketch.classList.add("arranged");
  sketch.style.maxWidth = ""; // What needs more than there is, such as a table, has it. Then the whole moves in its box.
}

/** The rows and grids whose parts need more room side by side than there is. */
function tightIn(sketch: HTMLElement): HTMLElement[] {
  const groups = all(".beside", sketch);
  const rooms = groups.map(({ offsetWidth }) => offsetWidth);
  sketch.classList.add("least");
  const needs = groups.map(({ offsetWidth }) => offsetWidth);
  sketch.classList.remove("least");
  return groups.filter((_, i) => needs[i]! > rooms[i]!);
}

/** The arrow for a place: along its longer side, with a head at each end that its sign says. */
function arrowIn({ offsetWidth: width, offsetHeight: height, dataset }: HTMLElement): string {
  const isAcross = width > height;
  const [begin, end, middle] = [1, Math.max(width, height) - 1, Math.min(width, height) / 2];
  const line = (...points: [along: number, beside: number][]) => {
    const places = points.map(([along, beside]) => [along, middle + beside]);
    return `M${places.map((place) => (isAcross ? place : place.reverse()).join(" ")).join("L")}`;
  };
  const head = (tip: number, back: number) => line([back, -4], [tip, 0], [back, 4]);
  const sign = dataset["sign"]!;
  return [
    line([begin, 0], [end, 0]),
    /^[<←↑↔↕]/.test(sign) ? head(begin, begin + 5) : "",
    /[>→↓↔↕]$/.test(sign) ? head(end, end - 5) : "",
  ].join("");
}
