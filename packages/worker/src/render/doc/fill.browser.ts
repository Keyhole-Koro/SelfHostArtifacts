/** The fields of a Markdown page (fields.ts), as they stand in the page: everybody reads them, and some fill them in. */
import { isConverting, make } from "../../ui/dom.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import type { Line } from "../frame/line.browser.ts";
import type { HeldField } from "../messages.ts";
import { type Field, fieldsIn, haveSameFields, marksWith, oneLine, withValues } from "./fields.ts";
import { DOC_WORDS } from "./words.ts";

const t = DOC_WORDS[document.documentElement.lang as Lang];

/**
 * Puts the values in place of the marks in what was drawn into `root`. Gives what stands there for each field, by its
 * number: its value, or the box to tick. Only these count, whatever else the page's own HTML looks like.
 */
export function showFields(root: HTMLElement, fields: Field[], key: string): Map<number, HTMLElement> {
  const shown = new Map<number, HTMLElement>();
  const marks = marksWith(key);
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walk.nextNode()) texts.push(walk.currentNode as Text);
  for (const text of texts) {
    const [before = "", ...rest] = text.data.split(marks);
    if (!rest.length) continue;
    const box = text.previousSibling;
    const parts: (string | HTMLElement)[] = [before];
    for (let i = 0; i < rest.length; i += 2) {
      const number = Number(rest[i]);
      const value = fields[number]?.value;
      if (typeof value === "string") {
        const place = make("span", { className: value ? "fill" : "fill empty", textContent: value });
        shown.set(number, place);
        parts.push(place);
      } else if (i === 0 && !before.trim() && box instanceof HTMLInputElement && box.type === "checkbox") {
        shown.set(number, box); // marked puts the box of a task right before its mark
      }
      parts.push(rest[i + 1] ?? "");
    }
    text.replaceWith(...parts.filter((part) => part !== ""));
  }
  for (const box of shown.values()) if (box instanceof HTMLInputElement) box.ariaLabel = labelOf(box);
  return shown;
}

/** A version of the page, as the site has it. */
interface Saved {
  version: number;
  md: string;
  fields: Field[];
}

/**
 * Lets the person fill in the page once the screen around it says that they may (artifact:fill-on). Each change goes to
 * the screen as the whole text with the values in it, and the version that the text is from (artifact:fill-change). The
 * screen saves by itself, and sends back what is saved then, with what others have filled in (artifact:fill-saved).
 *
 * A field that the person and somebody else have both filled in since is held: it keeps what the person wrote and is
 * marked, but that is not in the text. The screen asks which one stays (artifact:fill-choose), and all else is saved.
 */
export function letFillIn(root: HTMLElement, md: string, shown: Map<number, HTMLElement>, line: Line): void {
  let filling: ReturnType<typeof beginFilling> | undefined;
  line.hear(({ type, version, markdown, sent, take }) => {
    if (type === "artifact:fill-choose") return filling?.choose(take === "theirs");
    if (typeof version !== "number" || !Number.isInteger(version)) return;
    if (type === "artifact:fill-on") filling ??= beginFilling(root, { version, md, fields: fieldsIn(md) }, shown, line);
    if (type === "artifact:fill-saved" && typeof markdown === "string")
      filling?.takeOver(
        { version, md: markdown, fields: fieldsIn(markdown) },
        typeof sent === "string" ? fieldsIn(sent) : [],
      );
  });
}

type Input = HTMLTextAreaElement | HTMLInputElement;

/** Gives what takes over what was saved later on, and what puts into the held fields what the person has chosen. */
function beginFilling(root: HTMLElement, drawn: Saved, shown: Map<number, HTMLElement>, line: Line) {
  let saved = drawn;
  const inputs = [...shown].map(([number, place]) => ({ number, input: inputFor(place) }));
  /** The fields that somebody else has filled in too, each with what they wrote. */
  const held = new Map<Input, string>();
  const hold = (input: Input, theirs?: string): void => {
    if (theirs === undefined) held.delete(input);
    else held.set(input, theirs);
    input.classList.toggle("clash", theirs !== undefined);
  };
  attend(
    root,
    inputs.map(({ input }) => input),
    tellChanges,
  );

  function tellChanges(): void {
    const values = new Map<number, string | boolean>();
    const waits: HeldField[] = [];
    for (const { number, input } of inputs) {
      const [value, theirs] = [valueIn(input), held.get(input)];
      // Whoever writes what the other one has written has chosen.
      if (value === saved.fields[number]?.value) hold(input);
      else if (theirs === undefined) values.set(number, value);
      // (A field without words around it has no name: the question speaks of "the same field" then.)
      else waits.push({ number, label: nameOf(input), theirs, mine: String(value) });
    }
    const markdown = withValues(saved.md, saved.fields, values);
    const change = { type: "artifact:fill-change", version: saved.version, count: values.size, markdown } as const;
    line.tell({ ...change, ...(waits.length && { held: waits }) });
  }

  /** `sent` are the fields as the person's own save had them, if it is that which has made the newer version. */
  function takeOver(newer: Saved, sent: Field[]): void {
    // When the items themselves have changed, an input could belong to another one by now. The person is asked to reload.
    if (!haveSameFields(saved.md, newer.md)) {
      line.tell({ type: "artifact:fill-stale" });
      return;
    }
    // An input that shows what was saved before takes the newer value, for somebody else may have filled it in. One that
    // was changed since then keeps its own, which is saved next: unless the other one has changed it as well. What the
    // person has saved there themselves and written on in since, on a slow line, is no other one's.
    for (const { number, input } of inputs) {
      const [mine, was, now = ""] = [valueIn(input), saved.fields[number]?.value, newer.fields[number]?.value];
      if (mine === was) put(input, now);
      else if (now !== was && now !== mine && now !== sent[number]?.value && typeof now === "string") hold(input, now);
    }
    saved = newer;
    tellChanges();
  }

  /** The held fields take what the other one has saved, or what the person wrote there is saved now. */
  function choose(isTheirs: boolean): void {
    for (const [input, theirs] of [...held]) {
      if (isTheirs) put(input, theirs);
      hold(input);
    }
    tellChanges();
  }

  return { takeOver, choose };
}

const valueIn = (input: Input): string | boolean =>
  input instanceof HTMLInputElement ? input.checked : oneLine(input.value);

function put(input: Input, value: string | boolean): void {
  if (input instanceof HTMLInputElement) {
    input.checked = value === true;
  } else if (input.value !== value) {
    input.value = String(value);
    fitBox(input);
  }
}

/** A box to tick is there already, and only waits to be let. In place of a value comes a text box. */
function inputFor(place: HTMLElement): Input {
  if (place instanceof HTMLInputElement) {
    place.dataset["fill"] = "";
    place.disabled = false;
    return place;
  }
  const value = place.textContent ?? "";
  const box = make("textarea", { className: "fill", rows: 1, value, ariaLabel: labelOf(place) });
  place.replaceWith(box);
  return box;
}

const nameOf = ({ ariaLabel }: Input): string => (ariaLabel && ariaLabel !== t.fillIn ? ariaLabel : "");

/** What something to fill in is for, for screen readers: the first cell of its row, or the text around it. */
function labelOf(place: HTMLElement): string {
  const cell = place.closest("td");
  const first = cell?.closest("tr")?.cells[0];
  const about = first && first !== cell ? first : (place.closest("li, p, td, th, h1, h2, h3, h4") ?? place);
  // The items of a list in it are others. What is filled in, here or in a box beside this one, is not what it is for.
  const isOther = (node: Node) => /^[OU]L$/.test(node.nodeName) || (node instanceof Element && node.matches(".fill"));
  const texts =
    about === place ? [] : [...about.childNodes].filter((node) => !isOther(node)).map((node) => node.textContent);
  return texts.join("").replace(/\s+/g, " ").trim().slice(0, 80) || t.fillIn;
}

/** Keeps the text boxes in shape while somebody types, and says when anything has changed. */
function attend(root: HTMLElement, inputs: Input[], changed: () => void): void {
  const boxes = inputs.filter((input) => input instanceof HTMLTextAreaElement);
  const fitAll = () => boxes.forEach(fitBox);
  fitAll();
  // The lines change with the width of the page (a phone is turned, the side bar opens) and once the fonts are there.
  window.addEventListener("resize", fitAll);
  void document.fonts.ready.then(fitAll);
  root.addEventListener("input", ({ target }) => {
    if (target instanceof HTMLTextAreaElement && boxes.includes(target)) {
      keepOnOneLine(target);
      fitBox(target);
    }
    changed();
  });
  root.addEventListener("change", changed);
  // Enter goes to the next box, as in a form: a value has no line breaks.
  root.addEventListener("keydown", (e) => {
    // The Enter that ends a word in Japanese is not meant so.
    if (e.key !== "Enter" || isConverting(e) || !(e.target instanceof HTMLTextAreaElement)) return;
    const at = boxes.indexOf(e.target);
    if (at < 0) return;
    e.preventDefault();
    boxes[at + 1]?.focus();
  });
}

/** A line break that was typed or pasted becomes a space, and the caret stays where it is. In Safari it may be a \r\n. */
function keepOnOneLine(box: HTMLTextAreaElement): void {
  const lineBreak = /\r\n|\r|\n/g;
  if (box.value.search(lineBreak) < 0) return;
  const at = box.value.slice(0, box.selectionStart).replace(lineBreak, " ").length;
  box.value = box.value.replace(lineBreak, " ");
  box.setSelectionRange(at, at);
}

const measure = document.createElement("canvas").getContext("2d");

/**
 * A text box grows with what is in it. In a table it is as wide as its cell and takes more lines; elsewhere it gets as
 * wide as its text, up to the whole line, and then takes more lines.
 */
function fitBox(box: HTMLTextAreaElement): void {
  const style = getComputedStyle(box);
  if (!box.closest("td, th") && measure) {
    measure.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const edges = [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth]
      .map(Number.parseFloat)
      .reduce((sum, edge) => sum + edge);
    box.style.width = `${Math.ceil(measure.measureText(box.value).width + edges + 4)}px`;
  }
  box.style.height = "auto";
  box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
}
