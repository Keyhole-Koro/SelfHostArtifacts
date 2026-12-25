/** The passages of the page that people comment on: what is selected now, and what has comments already. */
import { all, make } from "../../ui/dom.browser.ts";
import { hear, tell } from "../frame/line.browser.ts";
import { linkAt } from "../frame/link.browser.ts";

const MARKS = "mark.artifact-comment";
const STYLE = `${MARKS}{background:rgba(245,196,0,.35);color:inherit;cursor:pointer;border-radius:2px}${MARKS}.on{background:rgba(245,196,0,.7)}`;

export function markPassages(): void {
  let known = "";
  const tellSelection = () => {
    const text = String(window.getSelection() ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 500);
    if (text === known) return;
    known = text;
    tell({ type: "artifact:selection", text });
  };
  document.addEventListener("mouseup", () => setTimeout(tellSelection, 0)); // a click ends a selection only after this
  document.addEventListener("keyup", tellSelection);
  // A finger that pulls the ends of what is selected does neither. A mouse that rests while it selects goes on.
  let pressed = false;
  for (const type of ["pointerdown", "pointerup", "pointercancel"] as const)
    document.addEventListener(type, ({ pointerType }) => {
      pressed = type === "pointerdown" && pointerType === "mouse";
    });
  let resting: ReturnType<typeof setTimeout> | undefined;
  document.addEventListener("selectionchange", () => {
    clearTimeout(resting);
    if (!pressed) resting = setTimeout(tellSelection, 300);
  });

  document.head.append(make("style", { textContent: STYLE }));
  hear("artifact:highlight", ({ quotes }) => {
    if (!Array.isArray(quotes)) return;
    for (const mark of all(MARKS)) mark.replaceWith(...mark.childNodes);
    for (const { id, text } of quotes.filter(isQuote)) mark(id, text);
  });
  hear("artifact:focus", ({ id }) => {
    const marks = all(MARKS);
    for (const mark of marks) mark.classList.toggle("on", mark.dataset["comment"] === id);
    marks.find((mark) => mark.dataset["comment"] === id)?.scrollIntoView({ block: "center", behavior: "smooth" });
  });
}

interface Quote {
  id: string;
  text: string;
}
function isQuote(value: unknown): value is Quote {
  const { id, text } = Object(value) as Partial<Record<string, unknown>>;
  return typeof id === "string" && typeof text === "string" && text !== "";
}

/** Marks the first place that has these words in one piece of text. */
function mark(id: string, words: string): void {
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    const at = text.data.indexOf(words);
    if (at < 0 || text.parentElement?.closest(`script,style,${MARKS}`)) continue;
    const onclick = (e: Event) => {
      if (!linkAt(e)) e.stopPropagation(); // one in a link opens what the link leads to as well (links.browser.ts)
      tell({ type: "artifact:comment", id });
    };
    const marked = make("mark", { className: "artifact-comment", onclick });
    marked.dataset["comment"] = id;
    const range = document.createRange();
    range.setStart(text, at);
    range.setEnd(text, at + words.length);
    range.surroundContents(marked);
    return;
  }
}
