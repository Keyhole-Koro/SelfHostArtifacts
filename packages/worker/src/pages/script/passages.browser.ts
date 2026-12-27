/**
 * What is said about passages of the page. They are marked in it (render/nav/passages.browser.ts). A press on one opens
 * its card at the passage (card.browser.ts), and a passage that is selected in the page can be commented on there.
 */
import { DRAFT, LONGEST, type Quote } from "../../render/messages.ts";
import { make, on } from "../../ui/dom.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { boxOf, keepCard } from "./card.browser.ts";
import { readerActs, type Stage } from "./stage.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];
/** How far the button stands from what is selected, and from the edge of the page. */
const GAP = 8;
const EDGE = 12;

export function markPassages(stage: Stage): void {
  const passages = () => JSON.parse(stage.about.quotes) as Quote[];
  let told = "";
  const mark = () => {
    told = stage.about.quotes;
    stage.tell({ type: "artifact:highlight", quotes: passages() });
  };
  stage.when("ready", mark);
  stage.when("told", () => {
    if (stage.about.quotes !== told) mark();
  });
  const card = keepCard(stage, passages);

  // A press on a marked passage in the page shows what is said about it, at the passage. The page says so, which is
  // anybody's: it counts when the reader has pressed something.
  stage.hears("artifact:comment", ({ id }) => {
    if (typeof id === "string" && id !== DRAFT && readerActs()) card.open(id);
  });
  // A press on a passage among the comments shows it in the page, which a phone has under them.
  on(
    "click",
    "[data-passage]",
    ({ dataset }: HTMLElement) => {
      if (matchMedia("(max-width: 700px)").matches) document.querySelector<HTMLElement>(".panel [data-close]")?.click();
      stage.tell({ type: "artifact:focus", id: dataset["passage"]! });
    },
    stage.over,
  );

  // What is selected in the page can be commented on: the button for it stands at the selection.
  let selected = "";
  const button = make("button", { type: "button", className: "btn go on-this", hidden: true }, t.onThis);
  button.addEventListener("click", () => {
    button.hidden = true;
    card.write(selected);
  });
  stage.area.append(button);
  stage.when("opened", () => {
    button.hidden = true;
  });
  stage.hears("artifact:selection", ({ text, first, last }) => {
    if (typeof text !== "string") return;
    selected = text.slice(0, LONGEST);
    button.hidden = !selected || !stage.about.canSay || card.isWriting();
    if (button.hidden) return;
    const [above, under] = [boxOf(first), boxOf(last)];
    button.classList.toggle("placed", !!above && !!under);
    if (!above || !under) return;
    // A finger has the browser's own menu above what it has selected.
    const page = stage.open.frame;
    const { offsetWidth: width, offsetHeight: height } = button;
    const fitsAbove = above.y - GAP - height >= EDGE;
    const fitsUnder = under.y + under.height + GAP + height <= page.offsetHeight - EDGE;
    const isUnder = matchMedia("(pointer: coarse)").matches ? fitsUnder || !fitsAbove : !fitsAbove && fitsUnder;
    const [x, y] = isUnder ? [under.x, under.y + under.height + GAP] : [above.x, above.y - GAP - height];
    const left = Math.max(EDGE, Math.min(x, page.offsetWidth - width - EDGE));
    button.style.left = `${page.offsetLeft + left}px`;
    button.style.top = `${page.offsetTop + Math.max(EDGE, Math.min(y, page.offsetHeight - height - EDGE))}px`;
  });
}
