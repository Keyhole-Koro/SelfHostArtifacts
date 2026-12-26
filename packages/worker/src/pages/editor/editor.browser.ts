/**
 * The screen on which somebody writes in a page, whatever they write in (a Sheet): it keeps what is not saved yet, says who
 * else is there, saves, and leads back to the page.
 */
import { find, isConverting, make } from "../../ui/dom.browser.ts";
import { say } from "../../ui/frame/toast.browser.ts";
import { goTo } from "../../ui/go.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { type Answer, isSignedOut, post, reach } from "../../ui/reach.browser.ts";
import { refusalWords } from "../../ui/refusal-words.ts";
import { fullTime, timeOfDay } from "../../ui/when.ts";
import { type Line, Strip } from "../script/strip.browser.ts";
import { type Draft, draftAt, dropDraft, keepDraft } from "./drafts.browser.ts";
import { EDIT_WORDS } from "./words.ts";

const lang = document.documentElement.lang as Lang;
const t = EDIT_WORDS[lang];

/** So long after the last key it is kept in this browser. */
const PAUSE = 400;
/** A save that takes no longer than this needs no words. */
const SHORT = 400;
/** So often the site hears that somebody is still writing, if it does not say how often. */
const BEAT = 20;

/** Another save has landed in the same instant. The site puts both together when it is asked again, so often at most. */
const RACES = 2;

/** What there is to say, the most important first: how saving goes, what one has to choose, … and what one could do. */
const ABOUT = ["saving", "clash", "files", "kept", "newer", "others", "hint"] as const;
type About = (typeof ABOUT)[number];

/** What the site says to a save (pages/editing.ts). */
export interface Saved {
  version: number;
  /** Whether that has changes of others in it, too. */
  merged: boolean;
  /** The text that is saved, or those of the files, where that is another one than what was sent. */
  markdown?: string;
  files?: Record<string, string>;
  /** Where to go from here. */
  to: string;
}

/** What it says if others have changed the same lines. */
export interface Clash {
  current_version: number;
  by: string;
  conflicts?: number;
  [more: string]: unknown;
}

/** What somebody writes in: the text of a page (text.browser.ts), or the files of one. */
export interface Sheet<Body extends object = object> {
  /** The version of the page that it goes back to. */
  readonly base: number;
  /** What is written in it. Nothing, if that is as it came. */
  readonly written: Body | undefined;
  /** Puts in what was written before. */
  takeUp(draft: Draft<Body>): void;
  /** Goes back to what came from the site. What this gives undoes that. */
  drop(): () => void;
  /** While something is on its way, nothing in it can be changed. */
  hold(isHeld: boolean): void;
  /** Saves it, together with `about`. Undefined when the site cannot be reached. */
  save(about: object): Promise<Answer | undefined>;
  /** It is saved like this now. */
  saved(now: Saved): void;
  /** Lets them choose where others have changed the same, if it can. */
  clash(answer: Clash): boolean;
  /** Whether they have to choose first. Then they are led there. */
  isChoosing(): boolean;
  focus(): void;
  end(): void;
}

export class Editor {
  /** What a script draws the text in. It comes and goes with the screen. */
  readonly box: HTMLElement;
  readonly page: string;
  /** Under this name the browser keeps what is written. */
  readonly name: string;
  readonly over: AbortSignal;
  readonly #over = new AbortController();
  readonly #form: HTMLFormElement;
  readonly #title: HTMLInputElement;
  readonly #strip: Strip<About>;
  readonly #sheet: Sheet;
  /** The version that is the latest one now. */
  #latest: number;
  #keeping: ReturnType<typeof setTimeout> | undefined;
  #beating: ReturnType<typeof setTimeout> | undefined;
  #isSaving = false;
  /** What was written is saved or dropped, so nothing of it is kept when they leave. */
  #isDone = false;
  /** What is said when they are somewhere else. */
  #farewell: (() => void) | undefined;

  constructor(box: HTMLElement, open: (editor: Editor) => Sheet) {
    this.box = box;
    this.page = box.dataset["page"]!;
    this.name = box.dataset["name"]!;
    this.over = this.#over.signal;
    this.#latest = Number(box.dataset["version"]);
    this.#form = box.closest("form")!;
    this.#title = find<HTMLInputElement>('.head input[name="title"]');
    // What stands in a screen that has come back is from before.
    this.#title.value = this.#title.defaultValue;
    this.#strip = new Strip(ABOUT, () => this.#sheet.focus(), find(".strip", this.#form));
    this.#sheet = open(this);
    this.#takeUp();
    this.#listen();
    void this.#beat();
  }

  say(about: About, line?: Line): void {
    if (!this.over.aborted) this.#strip.say(about, line);
  }

  #listen(): void {
    const { signal } = this.#over;
    this.#form.addEventListener("submit", (event) => this.#submitted(event), { signal });
    this.#title.addEventListener("input", () => this.changed(), { signal });
    this.#title.addEventListener("keydown", (event) => this.#goOnInText(event), { signal });
    // Before the frame's script takes it for a link like any other.
    document.addEventListener("click", (event) => this.#clicked(event), { signal, capture: true });
    document.addEventListener("keydown", (event) => this.#pressed(event), { signal });
    document.addEventListener("visibilitychange", () => document.hidden && this.#keep(), { signal });
    addEventListener("pagehide", () => this.#left(), { signal });
    addEventListener("pageshow", (event) => event.persisted && this.#beat(), { signal });
  }

  /** From the title, Enter leads to the text. */
  #goOnInText(event: KeyboardEvent): void {
    if (event.key !== "Enter" || isConverting(event) || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    this.#sheet.focus();
  }

  #pressed(event: KeyboardEvent): void {
    if (isConverting(event) || event.altKey || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s")
      return;
    event.preventDefault();
    this.#form.requestSubmit();
  }

  // --- What is not saved yet ---

  /** Something in the text or in the title is another one now. */
  changed(): void {
    this.#isDone = false;
    clearTimeout(this.#keeping);
    this.#keeping = setTimeout(() => this.#keep(), PAUSE);
    this.#tellNewer();
  }

  get #draft(): Draft | undefined {
    const { base, written } = this.#sheet;
    const title = this.#newTitle;
    if (!written && title === undefined) return undefined;
    return { base, at: Date.now(), ...(title !== undefined && { title }), ...(written && { body: written }) };
  }
  /** The title, if they have written another one. */
  get #newTitle(): string | undefined {
    const { value, defaultValue } = this.#title;
    return value.trim() === defaultValue ? undefined : value.trim();
  }

  #keep(): void {
    clearTimeout(this.#keeping);
    if (this.#isDone) return;
    const draft = this.#draft;
    if (!draft) dropDraft(this.name);
    // What stands there as it was keeps its time.
    else if (!isAlike(draft, draftAt(this.name))) keepDraft(this.name, draft);
  }

  /** Goes on with what they had written before, and says so. */
  #takeUp(): void {
    const draft = draftAt(this.name);
    if (!draft) return;
    this.#title.value = draft.title ?? this.#title.defaultValue;
    this.#sheet.takeUp(draft);
    this.say("kept", { words: t.kept(timeOf(draft.at)), act: { says: t.drop, does: () => this.#drop() } });
  }

  #drop(): void {
    const title = this.#title.value;
    const undo = this.#sheet.drop();
    this.#title.value = this.#title.defaultValue;
    this.changed();
    const does = () => {
      undo();
      this.#title.value = title;
      this.changed();
      this.say("kept");
    };
    this.say("kept", { words: t.dropped, act: { says: t.undo, does } });
  }

  focus(): void {
    this.#sheet.focus();
  }

  // --- Who else is there ---

  async #beat(): Promise<void> {
    clearTimeout(this.#beating);
    const answer = await post(this.#presence, (token) => ({ headers: { "x-csrf": token } }));
    if (this.over.aborted) return;
    let every = BEAT;
    if (answer?.ok && !isSignedOut(answer)) {
      const now = JSON.parse(answer.text) as { version: number; editing: string[]; every: number };
      every = now.every;
      this.#latest = now.version;
      this.#tellNewer();
      this.say("others", now.editing.length ? { words: t.also(now.editing) } : undefined);
    }
    this.#beating = setTimeout(() => this.#beat(), every * 1000);
  }
  get #presence(): string {
    return `/a/${this.page}/presence`;
  }

  #tellNewer(): void {
    this.say("newer", this.#latest > this.#sheet.base ? { words: t.newer(this.#latest) } : undefined);
  }

  // --- Saving ---

  /** Sends what is to be saved. Undefined when the site cannot be reached. */
  send(body: object): Promise<Answer | undefined> {
    const headers = { "content-type": "application/json" };
    return post(`/a/${this.page}/edit`, (token) => ({
      headers: { ...headers, "x-csrf": token },
      body: JSON.stringify(body),
    }));
  }

  async #submitted(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (this.#isSaving || this.#sheet.isChoosing()) return;
    this.#hold(true);
    this.say("saving");
    const late = setTimeout(() => this.say("saving", { words: t.saving, isUrgent: true }), SHORT);
    const title = this.#newTitle;
    const about = { base_version: this.#sheet.base, merge: true, ...(title !== undefined && { title }) };
    let answer = await this.#sheet.save(about);
    for (let i = 0; i < RACES && wasOvertaken(answer); i++) answer = await this.#sheet.save(about);
    clearTimeout(late);
    this.#hold(false);
    this.say("saving");
    if (answer?.ok && !isSignedOut(answer)) this.#saved(JSON.parse(answer.text) as Saved);
    else this.#refused(answer);
  }

  #hold(isHeld: boolean): void {
    this.#isSaving = isHeld;
    this.#title.readOnly = isHeld;
    this.#sheet.hold(isHeld);
  }

  #saved(now: Saved): void {
    this.#title.defaultValue = this.#title.value = this.#title.value.trim();
    this.#latest = now.version;
    this.#sheet.saved(now);
    this.#isDone = true;
    clearTimeout(this.#keeping);
    dropDraft(this.name);
    // Whoever has left meanwhile stays where they are.
    if (!this.over.aborted) goTo(now.to, "replace");
  }

  #refused(answer: Answer | undefined): void {
    // It is kept as it is now, whatever comes of it.
    this.#keep();
    if (answer?.status !== 409 || !this.#clash(answer)) this.say("saving", { ...this.#why(answer), isUrgent: true });
  }
  #why(answer: Answer | undefined): Line {
    if (!answer) return { words: t.notReached, act: { says: t.again, does: () => this.#form.requestSubmit() } };
    if (!isSignedOut(answer)) return { words: refusalWords(answer.status, answer.text, lang) };
    const back = encodeURIComponent(location.pathname + location.search);
    const does = () => location.assign(`/auth/login?next=${back}`);
    return { words: t.signedOut, act: { says: t.signIn, does } };
  }

  #clash(answer: Answer): boolean {
    const clash = clashIn(answer);
    if (!clash?.by) return false;
    this.#latest = Math.max(this.#latest, clash.current_version);
    return this.#sheet.clash(clash);
  }

  // --- Leaving ---

  #clicked(event: MouseEvent): void {
    const link = (event.target as Element).closest?.("[data-give-up]");
    if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const draft = this.#draft;
    this.#isDone = true;
    dropDraft(this.name);
    if (draft)
      this.#farewell = () =>
        say(
          t.dropped,
          wayBack(t.undo, () => keepDraft(this.name, draft), this.page),
        );
    goTo(`/a/${this.page}`, "replace");
  }

  #left(): void {
    this.#keep();
    clearTimeout(this.#beating);
    void reach(this.#presence, {
      method: "delete",
      headers: { "x-csrf": find<HTMLInputElement>('[name="csrf"]', this.#form).value },
      keepalive: true,
    });
  }

  /** The screen is another one now. */
  end(): void {
    this.#left();
    this.#over.abort();
    const isKept = !this.#isDone && draftAt(this.name);
    this.#sheet.end();
    if (this.#farewell) this.#farewell();
    else if (isKept)
      say(
        t.stays(this.#title.value || this.#title.defaultValue),
        wayBack(t.goOn, () => {}, this.page),
      );
  }
}

const isAlike = (one: Draft, other: Draft | undefined): boolean =>
  JSON.stringify({ ...one, at: 0 }) === JSON.stringify({ ...other, at: 0 });

/** The day only when it is another one. */
function timeOf(at: number): string {
  const [then, now] = [new Date(at), new Date()];
  const clock = { now: now.getTime(), ahead: -now.getTimezoneOffset(), lang };
  return (then.toDateString() === now.toDateString() ? timeOfDay : fullTime)(then.toISOString(), clock);
}

function clashIn({ text }: Answer): Clash | undefined {
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // Something between here and the site has answered.
  }
}
const wasOvertaken = (answer: Answer | undefined): boolean =>
  answer?.status === 409 && clashIn(answer)?.by === undefined;

/** A button that leads back to the page's editor. */
function wayBack(says: string, before: () => void, page: string): HTMLElement {
  const onclick = () => {
    before();
    goTo(`/a/${page}/edit`);
  };
  return make("button", { type: "button", onclick }, says);
}
