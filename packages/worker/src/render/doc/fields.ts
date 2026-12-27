/**
 * What there is to fill in on a Markdown page: `{{field}}`, or `{{field: value}}` once somebody has filled it in, is a
 * text box, and the [ ] or [x] of a task in a list is a box to tick. Those who may change the page fill them in where
 * they read it (fill.browser.ts), and what they fill in is written into the Markdown.
 *
 * A value is one line. `\`, `}`, `|` and backticks in it have a backslash before them: the `|` so that a field can stand
 * in a table, a backtick so that two of them never make code. The rich editor writes one before the braces, too
 * (`\{\{field\}\}`), and such a field counts as well. What looks like a field in code is none.
 */

export interface Field {
  /** Where it stands in the text: in which line, counted from 0, and from which character to which. */
  line: number;
  start: number;
  end: number;
  /** What is filled in, or whether the box is ticked. */
  value: string | boolean;
}

const INSIDE = String.raw`[ \t]*field(?:[ \t]*:((?:\\.|[^\\}\n])*?))?[ \t]*`;
const WRITTEN = String.raw`\{\{${INSIDE}\}\}|\\\{\\\{${INSIDE}\\\}\\\}`;
const TEXT_FIELD = new RegExp(WRITTEN, "g");
/** The field with which a text begins, and what is written in it: after two braces, or after two with a backslash each. */
export const FIELD_AT: RegExp = new RegExp(`^(?:${WRITTEN})`);
export const valueIn = (written = ""): string => written.replace(/\\(.)/g, "$1").trim();
/** The box of a task. One without words behind it is a task too: the editor leaves "- [ ]" where one is to be written. */
const TASK = /^((?:[ \t]*>)*[ \t]*(?:[*+-]|\d{1,9}[.)])[ \t]+)\[([ xX])\](?=[ \t]|\r?$)/;

/** The fields of a text, in its order. */
export function fieldsIn(md: string): Field[] {
  const found: Field[] = [];
  let fence = ""; // the marks that have opened a block of code
  let at = 0;
  for (const [line, text] of md.split("\n").entries()) {
    const add = (from: number, to: number, value: string | boolean) =>
      found.push({ line, start: at + from, end: at + to, value });
    const [, marks] = /^[ \t>]*(`{3,}|~{3,})/.exec(text) ?? [];
    if (fence) {
      if (marks?.startsWith(fence) && /^[ \t>]*(`+|~+)[ \t]*\r?$/.test(text)) fence = "";
    } else if (marks) {
      fence = marks;
    } else {
      const [, before, tick] = TASK.exec(text) ?? [];
      if (before) add(before.length, before.length + "[ ]".length, tick !== " ");
      // Code in the line is blanked out before the search. A value may have some in it, and is read from the line itself.
      const bare = text.replace(/\\.|(`+)[^`]*?\1/g, (all, ticks) => (ticks ? " ".repeat(all.length) : all));
      for (const { 0: all, 1: plain, 2: escaped, index } of bare.matchAll(TEXT_FIELD)) {
        const from = index + all.indexOf(":") + 1;
        const value = text.slice(from, from + (plain ?? escaped ?? "").length);
        add(index, index + all.length, valueIn(value));
      }
    }
    at += text.length + 1;
  }
  return found;
}

/** What is typed into a box as the value that it gives: without line breaks, and without spaces around it. */
export const oneLine = (typed: string): string => typed.replace(/[\r\n]+/g, " ").trim();

/** A field as it is written with this value. */
export function written(value: string | boolean): string {
  if (typeof value === "boolean") return value ? "[x]" : "[ ]";
  const line = oneLine(value).replace(/[\\}|`]/g, "\\$&");
  return line ? `{{field: ${line}}}` : "{{field}}";
}

/** The text with these values in its fields, by the field's place in the list. All the rest stays as it was. */
export function withValues(md: string, fields: Field[], values: ReadonlyMap<number, string | boolean>): string {
  return replaced(
    md,
    fields.flatMap(({ start, end }, i) => {
      const value = values.get(i);
      return value === undefined ? [] : { start, end, by: written(value) };
    }),
  );
}

/**
 * Whether two versions of a page have the same fields, whatever is filled in. A field has no name: it is known by its
 * place in the list, by its line, and by the heading above that. An item that took the place of another has other words.
 */
export function haveSameFields(md: string, other: string): boolean {
  const [these, those] = [purposesOf(md), purposesOf(other)];
  return these.length === those.length && these.every((purpose, i) => purpose === those[i]);
}

/**
 * What two have filled in at the same time, put together field by field: `written` is `was` with other values in some
 * fields, and `now` is what somebody else has saved meanwhile. Each field is a thing of its own, however near they
 * stand: the text is `now` with the values that `written` has changed. `clashes` are the fields, by their numbers, that
 * both have filled in, each in another way. There the text has what was `written`, and whoever saves it is asked first.
 *
 * Undefined when that cannot be said: `now` has other fields than `was`, or more than values were written.
 */
export function filledInto(was: string, written: string, now: string): { text: string; clashes: number[] } | undefined {
  const [before, mine, theirs] = [fieldsIn(was), fieldsIn(written), fieldsIn(now)];
  if (mine.length !== before.length || !haveSameFields(was, now)) return undefined;
  const values = new Map(mine.flatMap(({ value }, i) => (value === before[i]!.value ? [] : [[i, value] as const])));
  if (withValues(was, before, values) !== written) return undefined;
  const clashes = [...values.keys()].filter((i) => ![before[i]!.value, values.get(i)].includes(theirs[i]!.value));
  return { text: withValues(now, theirs, values), clashes };
}

/** What each field is for: its line with nothing filled in, under the heading above it. */
function purposesOf(md: string): string[] {
  const fields = fieldsIn(md);
  const nothing = new Map(fields.map(({ value }, i) => [i, typeof value === "boolean" ? false : ""]));
  const lines = withValues(md, fields, nothing).split("\n");
  let heading = "";
  const purposes = lines.map((line) => {
    const purpose = `${heading}\n${line}`;
    if (/^ {0,3}#{1,6}[ \t]/.test(line)) heading = line;
    return purpose;
  });
  return fields.map(({ line }) => purposes[line] ?? "");
}

/**
 * The text to draw. A mark with the number of its field stands in place of each text box, and behind each box to tick
 * and the space after it. `key` are digits that nobody who writes a page can know, so no text has marks of its own.
 *
 * A box at the end of its line gets the space too: the renderer draws a box only where something stands behind it.
 */
export function withMarks(md: string, fields: Field[], key: string): string {
  return replaced(
    md,
    fields.map(({ start, end, value }, i) => {
      const by = `\ue000${key}${i}\ue001`;
      if (typeof value !== "boolean") return { start, end, by };
      return /[ \t]/.test(md[end] ?? "") ? { start: end + 1, end: end + 1, by } : { start: end, end, by: ` ${by}` };
    }),
  );
}

/** Where split() takes what was drawn from such a text apart: into words, the number of a field, words, …, and words. */
export const marksWith = (key: string): RegExp => new RegExp(`\ue000${key}(\\d+)\ue001`);

/** The text with something else in place of these parts of it, which are in its order. */
function replaced(md: string, parts: { start: number; end: number; by: string }[]): string {
  let result = "";
  let at = 0;
  for (const { start, end, by } of parts) {
    result += md.slice(at, start) + by;
    at = end;
  }
  return result + md.slice(at);
}
