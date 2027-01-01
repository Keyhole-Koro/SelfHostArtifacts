/** Both have changed the same lines: here one sees what each has made of them, and says what stays. */
import type { Part } from "../../core/merge.ts";
import { all, make } from "../../ui/dom.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import type { Clash } from "./editor.browser.ts";
import { type Choice, chosenLines, hasWords } from "./sides.ts";
import { EDIT_WORDS } from "./words.ts";

const t = EDIT_WORDS[document.documentElement.lang as Lang];

/** So many lines before a place show where in the text it is. */
const NEAR = 2;

/** A text in which both have changed something, and the file that it is, if it is one of several. */
export interface Torn {
  parts: readonly Part[];
  path?: string;
}

/** What the two sides are called: the reader's, and that of the version that was saved meanwhile. */
type Names = readonly [mine: string, theirs: string];

/**
 * Draws all of those places, below what there is to say: who has saved the version that stands against the reader's
 * text. `take` gets the texts with what was chosen.
 */
export function drawSides(
  texts: readonly Torn[],
  { conflicts = 1, current_version: version, by, yours }: Clash,
  take: (texts: string[]) => void,
): HTMLElement {
  // Nobody is set against their own name: what they saved elsewhere is that version, and this is this tab.
  const says = yours ? t.ownClash(conflicts, version) : t.clash(conflicts, version, by);
  const names: Names = yours ? [t.here, t.versionThere(version)] : [t.mine, t.theirs(by)];
  const chosen = new Map<Part, Choice>();
  const places = texts.flatMap(({ parts, path }) => {
    const all = parts.flatMap((part, i) => {
      if (Array.isArray(part)) return [];
      // Until one says it, nothing is lost of what anybody has written.
      chosen.set(part, "both");
      const before = parts[i - 1];
      const near = Array.isArray(before) ? before.filter((line) => line.trim()).slice(-NEAR) : [];
      return [drawPlace(part, near, names, (choice) => chosen.set(part, choice))];
    });
    return path === undefined ? all : [make("h3", {}, path), ...all];
  });
  const textOf = ({ parts, path }: Torn) =>
    parts.flatMap((part) => chosenLines(part, chosen.get(part), path !== undefined)).join("\n");
  const taken = () => take(texts.map(textOf));
  const button = make("button", { type: "button", className: "btn", onclick: taken }, t.take);
  return make("div", { className: "sides", tabIndex: -1 }, make("p", {}, says), ...places, button);
}

function drawPlace(
  { mine, theirs }: Exclude<Part, string[]>,
  near: readonly string[],
  words: Names,
  choose: (choice: Choice) => void,
): HTMLElement {
  const side = (which: Choice, name: string, lines: readonly string[]) => {
    const made = make(
      "div",
      { className: "side" },
      make("small", {}, name),
      make("span", {}, hasWords(lines) ? lines.join("\n") : t.none),
    );
    made.dataset["side"] = which;
    return made;
  };
  const button = (which: Choice, says: string) => {
    const made = make("button", { type: "button", ariaPressed: "false", onclick: () => press(which) }, says);
    made.dataset["choice"] = which;
    return made;
  };
  const choices = make(
    "div",
    { className: "seg", role: "group" },
    button("mine", words[0]),
    button("theirs", words[1]),
    button("both", t.both),
  );
  const sides = make("div", { className: "two" }, side("mine", words[0], mine), side("theirs", words[1], theirs));
  const place = make(
    "section",
    {},
    ...(near.length ? [make("p", { className: "near" }, near.join("\n"))] : []),
    choices,
    sides,
  );
  const press = (which: Choice) => {
    choose(which);
    for (const one of all("[data-choice]", choices)) one.ariaPressed = String(one.dataset["choice"] === which);
    for (const one of all("[data-side]", sides))
      one.classList.toggle("gone", which !== "both" && one.dataset["side"] !== which);
  };
  press("both");
  return place;
}
