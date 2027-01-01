/**
 * Finds what the marks in a text enclose. Places in it are counted from 0, and the end of something is the place after
 * it. Anybody who may comment writes what everybody's page then has to turn into HTML: each of these goes through a text
 * once, when it is first asked, however many marks there are.
 */

/** Brackets within an address may nest this deep. */
const MAX_PARENS = 32;
/** How long the address and the title of a link may be together. */
const MAX_DESTINATION = 2100;

export const PUNCTUATION = /[!-/:-@[-`{-~]/;
export const WORD = /[A-Za-z0-9_]/;

/** A text without the backslashes that take the meaning from the mark after them. */
export const unescaped = (text: string): string => text.replace(/\\([!-/:-@[-`{-~])/g, "$1");

interface CodeSpan {
  /** How many backticks begin it. */
  marks: number;
  /** Undefined when as many never come again. Then they are just backticks. */
  end?: number;
}

/** Tells of the code that begins with the backticks at a place. */
export type CodeAt = (place: number) => CodeSpan;

export function codeIn(text: string): CodeAt {
  let places: Map<number, number[]> | undefined;
  return (place) => {
    places ??= backticksIn(text);
    let marks = 1;
    while (text[place + marks] === "`") marks++;
    const closing = firstFrom(place + marks, places.get(marks) ?? []);
    return { marks, end: closing === undefined ? undefined : closing + marks };
  };
}

/** Where backticks begin, by how many there are in a row. */
function backticksIn(text: string): Map<number, number[]> {
  const places = new Map<number, number[]>();
  for (const { 0: run, index } of text.matchAll(/`+/g)) {
    const same = places.get(run.length);
    if (same) same.push(index);
    else places.set(run.length, [index]);
  }
  return places;
}

/** The first of `sorted` that is `from` or more. */
function firstFrom(from: number, sorted: number[]): number | undefined {
  let [low, high] = [0, sorted.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle]! < from) low = middle + 1;
    else high = middle;
  }
  return sorted[low];
}

/** Gives the place of the `]` that closes the `[` at a place. */
export type BracketEnd = (place: number) => number | undefined;

export function bracketsIn(text: string, codeAt: CodeAt): BracketEnd {
  let ends: Map<number, number> | undefined;
  return (place) => {
    ends ??= bracketEnds(text, codeAt);
    return ends.get(place);
  };
}

/** The `]` for each `[`. Those in code and after a backslash are none. */
function bracketEnds(text: string, codeAt: CodeAt): Map<number, number> {
  const ends = new Map<number, number>();
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === "`") i = afterCode(codeAt, i) - 1;
    else if (c === "[") open.push(i);
    else if (c === "]") {
      const from = open.pop();
      if (from !== undefined) ends.set(from, i);
    }
  }
  return ends;
}

function afterCode(codeAt: CodeAt, place: number): number {
  const { marks, end } = codeAt(place);
  return end ?? place + marks;
}

/** Gives the place of the marks that close the emphasis which begins with `mark` at a place. */
export type EmphasisEnd = (place: number, mark: string) => number | undefined;

export function emphasisIn(text: string, codeAt: CodeAt): EmphasisEnd {
  /** Marks that nothing closes up to a place: they are not looked for again before it. */
  const openUntil = new Map<string, number>();
  return (place, mark) => {
    const single = mark.length === 1;
    const byWords = single || mark[0] === "_"; // snake_case and 2*3*4 are no emphasis
    const from = place + mark.length;
    if (place < (openUntil.get(mark) ?? 0)) return undefined;
    if (/\s/.test(text[from] ?? " ") || (byWords && WORD.test(text[place - 1] ?? ""))) return undefined;
    for (let i = from; i < text.length; i++) {
      const c = text[i];
      if (c === "\\") i++;
      else if (c === "`") i = afterCode(codeAt, i) - 1;
      else if (single && c === "\n") {
        openUntil.set(mark, i);
        return undefined;
      } else if (c === mark[0] && text.startsWith(mark, i)) {
        let end = i + mark.length;
        while (text[end] === mark[0]) end++;
        const isOther = single && end - i > 1; // ** within *…*
        const isEmpty = i === from || /\s/.test(text[i - 1] ?? "");
        const goesOn = byWords && WORD.test(text[end] ?? "");
        if (!isOther && !isEmpty && !goesOn) return end - mark.length; // the last two of *** end the bold
        i = end - 1;
      }
    }
    openUntil.set(mark, text.length);
    return undefined;
  };
}

/** What stands after the text of a link: (address "title"). The title is not shown. */
export function destinationAt(text: string, place: number): { address: string; end: number } | undefined {
  const part = text.slice(place, place + MAX_DESTINATION);
  if (part[0] !== "(") return undefined;
  let i = 1;
  const skip = (signs: RegExp) => {
    while (i < part.length && signs.test(part[i]!)) i++;
  };
  skip(/[\u0000- ]/);
  let address: string;
  if (part[i] === "<") {
    const end = part.indexOf(">", i);
    if (end < 0) return undefined;
    address = part.slice(i + 1, end);
    i = end + 1;
  } else {
    const from = i;
    let open = 0;
    for (; i < part.length && part[i]! > " "; i++) {
      if (part[i] === "\\") i++;
      else if (part[i] === "(") open++;
      else if (part[i] === ")") open--;
      if (open > MAX_PARENS) return undefined;
      if (open < 0) break;
    }
    address = unescaped(part.slice(from, i));
  }
  skip(/\s/);
  if (part[i] === '"' || part[i] === "'") {
    const end = part.indexOf(part[i]!, i + 1);
    if (end < 0) return undefined;
    i = end + 1;
    skip(/\s/);
  }
  return part[i] === ")" ? { address, end: place + i + 1 } : undefined;
}

/** An address as it is found in a sentence, without the marks after it that are the sentence's own. */
export function withoutSentenceMarks(address: string): string {
  let unopened = 0;
  for (const c of address) unopened += c === ")" ? 1 : c === "(" ? -1 : 0;
  let end = address.length;
  for (; end > 0; end--) {
    const c = address[end - 1]!;
    if (c === ")" && unopened > 0) unopened--;
    else if (!".,:;!?'*".includes(c)) break;
  }
  return address.slice(0, end);
}
