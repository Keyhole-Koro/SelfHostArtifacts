/**
 * The screen of a page: opens the page in its frame, keeps it open, and lets the frame and the screen around it work
 * together. The frame's script (ui/frame.browser.ts) goes from screen to screen, and says when it has "turned".
 */
import { all, find } from "../../ui/dom.browser.ts";
import type { How } from "../../ui/frame/turn.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { DRAFTS, draftAt } from "../editor/drafts.browser.ts";
import { layPapers } from "../papers/papers.browser.ts";
import { isHeldBack, watchBusy } from "./busy.browser.ts";
import { fillIn } from "./filling.browser.ts";
import { leadToFound } from "./found.browser.ts";
import "./mentions.browser.ts";
import { markPassages } from "./passages.browser.ts";
import { keepPlace } from "./place.browser.ts";
import { keepSettled } from "./settled.browser.ts";
import { Stage, takeKeys } from "./stage.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];

/** Somebody has saved a newer version. The one that is open stays under the eyes of who reads it, until they ask. */
function offerNewer(stage: Stage): void {
  stage.when("opened", () => stage.strip.say("newer"));
  stage.when("told", () => {
    const { version, by, isAsked } = stage.about;
    if (version <= stage.open.version) return stage.strip.say("newer");
    if (isAsked) return void stage.showLatest();
    stage.strip.say("newer", { words: t.newer(version, by), act: { says: t.show, does: () => stage.showLatest() } });
  });
}

const PARTS = [keepPlace, markPassages, fillIn, offerNewer, layPapers, takeKeys, leadToFound, watchBusy];

/** Whoever has begun to write in the page, and not saved that, goes on there. Else the link says what the server wrote. */
function sayBegun(): void {
  for (const link of all("a[data-begun]")) {
    const words = find("span:not(.ic)", link);
    if (words.textContent !== t.goOn) link.dataset["says"] = words.textContent ?? "";
    words.textContent = draftAt(link.dataset["begun"]!) ? t.goOn : (link.dataset["says"] ?? words.textContent);
  }
}
// A save can come home after whoever wrote has gone on to the page (../editor/editor.browser.ts).
document.addEventListener(DRAFTS, sayBegun);

let stage: Stage | undefined;
/** The reader has pressed something on this screen: what comes next, they have asked for here. */
let hasActed = false;
for (const act of ["click", "submit"])
  document.addEventListener(
    act,
    () => {
      hasActed = true;
    },
    { capture: true },
  );

/** Where the reader was in the page that this screen showed, for the next screen if that shows the same page. */
let handed: { page: string; spot: number | undefined; file: string | undefined } | undefined;

function look(): void {
  sayBegun();
  keepSettled();
  const box = document.querySelector<HTMLElement>(".stage");
  if (stage && stage.box !== box) {
    // Whoever goes from one version of a page to another stays at the lines that they were at. The way back that the
    // browser offers leads to where they were at that step.
    handed = hasActed ? { page: stage.about.page, spot: stage.spot, file: stage.file } : undefined;
    stage.end();
    stage = undefined;
  }
  hasActed = false;
  if (!box) handed = undefined;
  // A screen that has come back waits for what the server says of it now: its address may have run out.
  if (!box || "kept" in box.dataset) return;
  if (stage) stage.happened("told");
  else if (!isHeldBack(box, look)) {
    stage = new Stage(box);
    if (handed?.page === stage.about.page) [stage.spot, stage.file] = [handed.spot, handed.file];
    handed = undefined;
    for (const part of PARTS) part(stage);
    const { src, version } = stage.about;
    stage.show(src, version);
  }
}
look();
document.addEventListener("turned", look);

/** Beside the page, the line that the address asks for (?share=1) opens and comes in sight. */
function openLine(): void {
  for (const word of new URLSearchParams(location.search).keys()) {
    const line = document.querySelector<HTMLDetailsElement>(`.panel .opens[data-key="${CSS.escape(word)}"]`);
    if (!line) continue;
    line.open = true;
    line.scrollIntoView({ block: "nearest" });
  }
}
openLine();
document.addEventListener("turned", (event) => {
  // Whoever has closed it meanwhile is not disturbed when the same screen is drawn anew.
  if ((event as CustomEvent<How>).detail === "push") openLine();
});
