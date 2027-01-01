import type { Around } from "../../fronts/around.ts";
import type { Question } from "../../issues/asked.ts";
import { receives } from "../../issues/receive-part.ts";
import { attributes, type Html, html, type Piece } from "../../ui/html.ts";
import { icon } from "../../ui/icons.ts";
import type { Lang } from "../../ui/lang.ts";
import { form, title, toast } from "../../ui/parts.ts";
import { addressAfter, addressWith, justDone, type Screen } from "../../ui/screen.ts";
import { FRAME_WORDS } from "../../ui/words.ts";
import { type SprintPlace, sprintAddress } from "../address.ts";
import type { Story } from "../rows.ts";
import { SPRINT_WORDS } from "../words.ts";

// What the screen of the plan and that of the sprint which runs have in common.

export type Words = (typeof SPRINT_WORDS)["en"];

/** Somebody as whoever looks knows them. Null: the owner, or an agent if it is about who does something. */
export function who(
  { viewer, lang }: Screen,
  id: string | null,
  name: string | null,
  otherwise: "owner" | "agent",
): string {
  const t = SPRINT_WORDS[lang];
  if (id === viewer.userId || (id === null && otherwise === "owner" && viewer.role === "root")) return t.you;
  return name ?? t[otherwise];
}

/** The questions that somebody is to answer: whoever receives the issue, or the owner. */
export function questionsFor(screen: Screen, story: Story): Question[] {
  const questions = JSON.parse(story.questions) as Question[];
  return screen.viewer.role === "root"
    ? questions.filter(({ to }) => to === null)
    : receives(screen, story)
      ? questions.filter(({ to }) => to !== null)
      : [];
}

/** It waits for whoever looks to decide something: a question, or that the owner put it on top without one. */
export const isAsked = (screen: Screen, story: Story): boolean =>
  !!story.since &&
  (questionsFor(screen, story).length > 0 || (screen.viewer.role === "root" && story.questions === "[]"));

/** The two screens, one beside the other, and which sprint this one is about. */
export function head({ screen, project }: Around, at: SprintPlace, ways: boolean, says: Piece): Html {
  const t = SPRINT_WORDS[screen.lang];
  const way = (to: SprintPlace, name: string) =>
    html`<a href="${sprintAddress(project.name, to)}"${attributes({ "aria-current": to === at && "true" })}>${name}</a>`;
  return html`<div class="sprint-head">${
    ways && html`<nav class="seg" aria-label="${t.ways}">${way("sprint", t.now)}${way("plan", t.next)}</nav>`
  }<p>${says}</p></div>`;
}

/** Its goal, large, with the way to change it for whoever plans. While there is none, they write it at once. */
export function goalOf(screen: Screen, project: string, { n, goal }: { n: number; goal: string }, may: boolean): Html {
  const t = SPRINT_WORDS[screen.lang];
  if (!may) return html`<h2 class="goal">${goal ? title(goal) : html`<span class="soft">${t.noGoal}</span>`}</h2>`;
  const field = html`<textarea class="title" name="goal" rows="1" maxlength="200" aria-label="${t.goal}" placeholder="${t.asksGoal}" data-draft="goal:${project}.${n}">${goal}</textarea>`;
  const send = (inner: Piece) =>
    form(screen, `${sprintAddress(project, "plan")}/goal`, { n, back: addressAfter(screen, "goal") }, inner);
  if (!goal)
    return html`<div class="goal">${send(html`${field}<div class="acts"><button class="btn">${t.save}</button></div>`)}</div>`;
  const ends = html`<div class="acts"><button type="reset" class="btn flat">${t.cancel}</button><button class="btn go">${t.save}</button></div>`;
  return html`<div class="goal"><h2>${title(goal)}</h2><details class="edit" data-key="goal"><summary class="tool" aria-label="${t.change}" title="${t.change}">${icon("write", 18)}</summary>${send(html`${field}${ends}`)}</details></div>`;
}

/** A button that does something with an issue. The line that says so has the way to undo it (saysSprint). */
export const deed = (
  screen: Screen,
  key: string,
  what: string,
  values: Parameters<typeof form>[2],
  button: Html,
  did?: string,
): Html => {
  const back = did ? addressAfter(screen, did, key) : addressWith(screen.url, {});
  return form(screen, `/issues/${key}/sprint`, { what, ...values, back }, button);
};

/** A button that is a sign, with its words for whoever points at it or hears it. */
export const signButton = (sign: "up" | "down" | "minus" | "plus", says: string, disabled = false): Html =>
  html`<button class="tool"${attributes({ "aria-label": says, title: says, disabled })}>${icon(sign, 20)}</button>`;

/** What undoes each of these. */
const UNDO: Record<string, string> = { in: "out", out: "in", by: "leave", now: "leave" };

/** The line that says what was just done, if it was one of the deeds of these screens. */
export function saysSprint(screen: Screen): Piece {
  const { what = "", about = "" } = justDone(screen) ?? {};
  const { did } = SPRINT_WORDS[screen.lang];
  if (what === "goal") return toast(did.goal);
  if (what === "started" && /^\d+$/.test(about)) return toast(did.started(about));
  if (!/^[A-Z][A-Z0-9]*-\d+$/.test(about)) return undefined;
  if (what !== "in" && what !== "out" && what !== "by" && what !== "now" && what !== "reviewed") return undefined;
  const undo = UNDO[what];
  return toast(
    did[what](about),
    undo &&
      screen.viewer.role === "root" &&
      deed(screen, about, undo, {}, html`<button>${FRAME_WORDS[screen.lang].undo}</button>`, "undone"),
  );
}

/** "3 h 20 min", or in days what takes longer than two. Nothing is said of what there is none of. */
export function howLong(milliseconds: number, lang: Lang): string {
  const t = SPRINT_WORDS[lang];
  const minutes = Math.round(milliseconds / 6e4);
  const hours = Math.floor(minutes / 60);
  return hours >= 48 ? t.days(Math.floor(hours / 24), hours % 24) : t.long(hours, minutes % 60);
}
