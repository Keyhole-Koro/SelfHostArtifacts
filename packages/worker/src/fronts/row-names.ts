import {
  FRONT_FIELDS,
  type FrontField,
  type FrontKind,
  type IssueState,
  OPEN_STATES,
  type Where,
} from "@codesk/shared";
import type { Lang } from "../ui/lang.ts";
import { KIND_WORDS, type KindWords } from "../ui/words.ts";
import { FRONT_WORDS } from "./words.ts";

/**
 * What rows are called, by what they have in common: issues in review and in progress are "in flight", those of a milestone
 * are called like it. A block without a title is named so, a group in a list, and what somebody picked.
 */
export function nameOfRows(lang: Lang, of: FrontKind, where: Where = {}): string {
  const t = FRONT_WORDS[lang];
  const words = (field: string) => [where[field] ?? []].flat().map(String);
  const priorities = words("priority").map((name) => t.priorities[name as keyof KindWords["priorities"]] ?? name);
  const reviewed = [where["reviewed"] ?? []].flat().map((value) => nameOfValue(lang, "reviewed", value));
  const by = [...words("milestone"), ...words("label"), ...priorities, ...reviewed];
  const are = where["waiting"] === true ? t.waiting : nameOfStates(lang, words("state") as IssueState[]);
  if (are || by.length) return t.narrowed(are, by);
  return where["waiting"] === false ? t.notWaiting : KIND_WORDS[lang][of];
}

/**
 * What a list in groups is called that has no title: like the headings in it, "In review / In progress". Which months or
 * milestones there are nobody knows before its rows: that is "Pages by month".
 */
export function nameOfGroups(lang: Lang, of: FrontKind, group: string, where: Where = {}): string {
  const t = FRONT_WORDS[lang];
  const { [group]: those, ...others } = where;
  if (those === undefined) {
    const { time } = (FRONT_FIELDS[of] as Record<string, FrontField>)[group] ?? {};
    return t.inGroups(nameOfRows(lang, of, others), time ? t.month : (t.fields[group] ?? group));
  }
  const headings = [those].flat().map((one) => nameOfRows(lang, of, { [group]: one } as Where));
  return t.narrowed(t.beside(headings), Object.keys(others).length ? [nameOfRows(lang, of, others)] : []);
}

function nameOfStates(lang: Lang, states: IssueState[]): string {
  const t = FRONT_WORDS[lang];
  const allIn = (...some: IssueState[]) => states.length > 1 && states.every((state) => some.includes(state));
  if (allIn("in_review", "in_progress")) return t.inFlight;
  if (allIn("todo", "backlog")) return t.nextUp;
  // Nobody has to be told that all open ones are there.
  if (OPEN_STATES.every((state) => states.includes(state))) return "";
  return t.narrowed(
    "",
    states.map((state) => KIND_WORDS[lang].states[state] ?? state),
  );
}

/** What a value is called beside the name of its field. Our own words are in the reader's language, those of people stay. */
export function nameOfValue(lang: Lang, field: string, value: string | boolean): string {
  const t = FRONT_WORDS[lang];
  const { states, priorities } = KIND_WORDS[lang];
  if (field === "state") return states[value as IssueState] ?? String(value);
  if (field === "priority") return priorities[value as keyof typeof priorities] ?? String(value);
  if (field === "waiting") return value ? t.waiting : t.notWaiting;
  if (field === "reviewed") return value ? t.reviewed : t.notReviewed;
  return String(value);
}
