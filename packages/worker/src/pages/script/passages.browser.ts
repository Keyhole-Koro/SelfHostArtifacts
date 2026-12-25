/**
 * What is said about passages of the page. They are marked in it (render/nav/passages.browser.ts), and a passage that is
 * selected there can be commented on.
 */
import { all, find, make, on } from "../../ui/dom.browser.ts";
import { goTo, showPart } from "../../ui/go.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import type { Stage } from "./stage.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];
/** The most that a passage has. */
const LONGEST = 500;

/** The passage that is written about, until the comment is sent or the passage taken off. */
let quoted = "";
/** Puts it above the field where a thread begins, if there is one now. It goes along with the form. */
function showQuoted(): void {
  for (const place of all("[data-quoting]")) {
    if (!quoted) place.replaceChildren();
    if (!quoted || place.querySelector("q")?.textContent === quoted) continue;
    const parts = find<HTMLTemplateElement>("template[data-quote]").content.cloneNode(true) as DocumentFragment;
    find("q", parts).textContent = quoted;
    find<HTMLInputElement>("input", parts).value = quoted;
    place.replaceChildren(parts);
  }
}
function quote(words: string): void {
  quoted = words;
  showQuoted();
}
on("click", "[data-quoting] button", () => {
  quote("");
  document.getElementById("say")?.focus();
});
document.addEventListener("reset", ({ target }) => {
  if ((target as HTMLFormElement).querySelector("[data-quoting]")) quote("");
});

export function markPassages(stage: Stage): void {
  quote("");
  const passages = () => JSON.parse(stage.about.quotes) as { id: string; text: string }[];
  let told = "";
  const mark = () => {
    told = stage.about.quotes;
    stage.tell({ type: "artifact:highlight", quotes: passages() });
  };
  stage.when("ready", mark);
  stage.when("told", () => {
    if (stage.about.quotes !== told) mark();
  });

  /** Opens the comments beside the page, at the one that this fragment names. */
  const openComments = (hash = "") => goTo(`${stage.path}?comments=1${hash}`);

  // A press on a marked passage in the page shows what is said about it.
  stage.hears("artifact:comment", ({ id }) => {
    if (!passages().some((one) => one.id === id)) return;
    const hash = `#c-${id}`;
    if (document.getElementById(hash.slice(1))) showPart(hash);
    else openComments(hash);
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

  let selected = "";
  let isToWrite = false;
  const write = () => {
    showQuoted();
    const field = document.getElementById("say");
    if (isToWrite && field) {
      isToWrite = false;
      field.focus();
    }
  };
  const button = make("button", { type: "button", className: "btn go on-this", hidden: true }, t.onThis);
  button.addEventListener("click", () => {
    button.hidden = true;
    isToWrite = true;
    quote(selected);
    if (document.getElementById("say")) write();
    else openComments();
  });
  stage.area.append(button);
  stage.when("told", write);
  stage.when("opened", () => {
    button.hidden = true;
  });
  stage.hears("artifact:selection", ({ text }) => {
    if (typeof text !== "string") return;
    selected = text.slice(0, LONGEST);
    button.hidden = !selected || !stage.about.canSay;
  });
}
