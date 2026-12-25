import { type PROJECT_COLOURS, PROJECT_SIGNS, type ProjectLook } from "@artifact/shared";
import { type Html, html } from "./html.ts";
import { icon } from "./icons.ts";

/** A project as it is known wherever it is named. */
export interface KnownProject {
  name: string;
  look?: ProjectLook | undefined;
}

/** The hue of each colour. Vermilion (33) is none of them: it always means "your turn". */
const HUES: Record<(typeof PROJECT_COLOURS)[number], number> = {
  gold: 88,
  moss: 128,
  green: 158,
  teal: 192,
  sky: 228,
  blue: 258,
  violet: 292,
  plum: 328,
};

/** The hue of a project: that of its colour, or one that comes from its name and is always the same. */
export function hueOf({ name, look }: KnownProject): number {
  if (look?.colour && Object.hasOwn(HUES, look.colour)) return HUES[look.colour];
  const all = Object.values(HUES);
  let sum = 7;
  for (const letter of name) sum = (sum * 31 + letter.codePointAt(0)!) % 65_521;
  return all[sum % all.length]!;
}

/** The sign of a project in its colour; without one, its first letters. */
export function tile(project: KnownProject, size = 22): Html {
  const sign = PROJECT_SIGNS.find((ours) => ours === project.look?.sign); // A newer version of the site has others.
  return html`<span class="tile" style="--h:${hueOf(project)}" aria-hidden="true">${sign ? icon(sign, size) : lettersOf(project.name)}</span>`;
}

/** Before a row that is about something in a project, or in none: its tile, smaller. */
export function projectSign(known: readonly KnownProject[], name: string | null | undefined): Html {
  if (!name) return html`<span class="tile none">${icon("page", 17)}</span>`;
  return tile(known.find((project) => project.name === name) ?? { name }, 17);
}

/** One or two letters: "Harbor" is Ha, "tide-table" and "TideTable" are TT, "潮見表" is 潮. */
export function lettersOf(name: string): string {
  const words = name.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").match(/\p{L}[\p{L}\p{M}\p{N}]*/gu) ?? [name.trim()];
  const [one = "", two] = words;
  if (!/^\p{Script=Latin}/u.test(one)) return [...one][0] ?? "";
  if (two && /^\p{Script=Latin}/u.test(two)) return (one[0]! + two[0]!).toUpperCase();
  return one[0]!.toUpperCase() + (one[1] ?? "").toLowerCase();
}
