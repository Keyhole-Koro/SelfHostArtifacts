/**
 * The words that a document shows, and where it shows them: what is pressed in a preview (../preview/pressed.ts), and the
 * place of a reader or of somebody who writes, which is told in words as well.
 */
import { type Pressed, partShown, pressedIn, SPACES, writtenIn } from "../preview/pressed.ts";

/** What stands there and is none of the words that are shown. */
const UNSEEN = "script, style, noscript, textarea";
/** For a place, neither is what the page shows for a sign in its text (doc/macros.browser.ts): the text has no such words. */
export const NOT_WRITTEN = `${UNSEEN}, .macro`;

/** The texts in `root`, in their order. */
function* textsIn(root: Node, unseen: string): Generator<Text> {
  const all = (root.ownerDocument ?? document).createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) {
    const text = all.currentNode as Text;
    if (!text.parentElement?.closest(unseen)) yield text;
  }
}

/** The words around the letter at `at` of a text in `root`. */
export function wordsOf(text: Text, at: number, root: Node, unseen = UNSEEN): Pressed | undefined {
  function* before(): Generator<string> {
    for (const one of textsIn(root, unseen)) {
      if (one === text) return;
      yield one.data;
    }
  }
  return pressedIn(text.data, at, before());
}

/**
 * The text in `root` that shows these words, and where in it the letter is. Where it shows only a part of them, as of
 * what somebody has not saved yet, the longest part.
 */
export function textWith(pressed: Pressed, root: Node, unseen = UNSEEN): [Text, number] | undefined {
  const texts = [...textsIn(root, unseen)];
  const shown = texts.map((text) => text.data.replace(SPACES, " "));
  const { words, at, before } = shown.some((one) => one.includes(pressed.words))
    ? pressed
    : (partShown(pressed, shown.join("\0")) ?? pressed);
  let last: [Text, number] | undefined;
  let left = before;
  for (const [n, text] of texts.entries()) {
    for (let i = shown[n]!.indexOf(words); i >= 0; i = shown[n]!.indexOf(words, i + 1)) {
      last = [text, writtenIn(text.data, i + at)];
      if (!left--) return last;
    }
  }
  return last;
}

/** Where a letter is drawn, if it is. */
export function boxOf(text: Text, at: number): DOMRect | undefined {
  const range = (text.ownerDocument ?? document).createRange();
  range.setStart(text, Math.min(at, text.length));
  range.setEnd(text, Math.min(at + 1, text.length));
  const [box] = range.getClientRects();
  return box?.height ? box : undefined;
}

/**
 * The first words in `root` that begin below `edge`, the upper edge of what is seen. Where one text fills all of that, it
 * is this one: then it begins above the edge.
 */
export function firstInSight(root: Node, edge: number, height: number, unseen = UNSEEN): [Text, DOMRect] | undefined {
  let above: [Text, DOMRect] | undefined;
  for (const text of textsIn(root, unseen)) {
    const first = text.data.search(/[^ \t\n\f\r]/);
    const box = first < 0 ? undefined : boxOf(text, first);
    if (!box) continue;
    if (box.top >= edge + height) break;
    if (box.top >= edge) return [text, box];
    above = [text, box];
  }
  // What is shown of it reaches into sight, and nothing else begins there.
  const range = above?.[0].ownerDocument.createRange();
  range?.selectNodeContents(above![0]);
  return range && range.getBoundingClientRect().bottom > edge ? above : undefined;
}
