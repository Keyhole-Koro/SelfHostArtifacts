/**
 * The screen on which somebody writes in a page, whatever they write in (a Sheet): it keeps what is not saved yet, says who
 * else is there, saves, and leads back to the page.
 *
 * Saving with the keys (Ctrl or Cmd with S) is what one does while writing: it stays here, and the caret where it is. The
 * button is for whoever is done, and leads back to the page. Either way one can go on writing while it is on its way:
 * the site gets the text as it was at the press, and what comes later waits here like all that is not saved. Whoever goes
 * elsewhere meanwhile is told there what became of it, and nothing that is saved waits here as if it were not.
 *
 * The place is kept both ways (../script/places.browser.ts): the editor opens where one was reading, or where one wrote
 * last in what is not saved yet, and the page afterwards shows where one was writing.
 */
import { type Place, placeIn } from "../../render/preview/pressed.ts";
import { find, isConverting, make } from "../../ui/dom.browser.ts";
import { say } from "../../ui/frame/toast.browser.ts";
import { goTo } from "../../ui/go.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { hostOf, movedTo, saysUnsaved } from "../../ui/moved.browser.ts";
import { MOVED_WORDS } from "../../ui/moved-words.ts";
import { type Answer, isSignedOut, post, reach, signInAt } from "../../ui/reach.browser.ts";
import { refusalWords } from "../../ui/refusal-words.ts";
import { fullTime, timeOfDay } from "../../ui/when.ts";
import { forgetPlace, keepPlace, placeAt } from "../script/places.browser.ts";
import { type Line, Strip } from "../script/strip.browser.ts";
import { type Begun, begunAt, forgetBegun, sayGone, sayStays, stillBegun, takeAway } from "./begun.browser.ts";
import { type Draft, draftAt, dropDraft, keepDraft, tellDrafts } from "./drafts.browser.ts";
import { EDIT_WORDS } from "./words.ts";

const lang = document.documentElement.lang as Lang;
const t = EDIT_WORDS[lang];
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** So long after the last key it is kept in this browser. */
const PAUSE = 400;
/** A save that takes no longer than this needs no words. */
const SHORT = 400;
/** So often the site hears that somebody is still writing, if it does not say how often. */
const BEAT = 20;

/** Another save has landed in the same instant. The site puts both together when it is asked again, so often at most. */
const RACES = 2;
/** So long after the last key the writing rests. */
const REST = 400;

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
  /** The reader has saved that version themselves, in another tab or on another device. */
  yours?: boolean;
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
  /** Saves it as it is now, together with `about`. Undefined when the site cannot be reached. */
  save(about: object): Promise<Answer | undefined>;
  /** What was sent last is saved like this now. What has been written since stays, on top of that. */
  saved(now: Saved): void;
  /** Whether something else stands in it by now than what was sent last. */
  hasGoneOn(): boolean;
  /** Lets them choose where others have changed the same, if it can. The answer is one to what stands in it. */
  clash(answer: Clash): boolean;
  /** Whether they have to choose first. Then they are led there. */
  isChoosing(): boolean;
  /** Where they are in it, in the words that the page shows there. Undefined when that cannot be said. */
  place(): Place | undefined;
  /** Goes to where these words are, if it has them. */
  goTo(place: Place): void;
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
  readonly #saves: HTMLButtonElement;
  readonly #strip: Strip<About>;
  readonly #sheet: Sheet;
  /** The version that is the latest one now. */
  #latest: number;
  #keeping: ReturnType<typeof setTimeout> | undefined;
  /** Where they were when that could be said last. */
  #place: Place | undefined;
  #beating: ReturnType<typeof setTimeout> | undefined;
  #isSaving = false;
  /** They have pressed once more while a save was on its way: whether they go on writing here after that one, too. */
  #next: boolean | undefined;
  /** Something was written so many times. */
  #changes = 0;
  /** What was written is saved or dropped, so nothing of it is kept when they leave. */
  #isDone = false;
  /** They have asked for the page as it was, which says what is said when they are there. */
  #farewell: (() => void) | undefined;
  /** The page was begun just now, and nothing is saved in it yet (begun.browser.ts). */
  #begun: ReturnType<typeof begunAt>;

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
    this.#saves = find<HTMLButtonElement>('.head button[form="edit"]');
    if (isMac) this.#saves.title = this.#saves.title.replace("Ctrl+", "⌘");
    this.#strip = new Strip(ABOUT, () => this.#sheet.focus(), find(".strip", this.#form));
    this.#begun =
      this.#latest === 1 ? begunAt(this.page, document.querySelector<HTMLElement>("[data-give-up]")) : undefined;
    this.#sheet = open(this);
    const begun = draftAt(this.name);
    if (begun) this.#takeUp(begun);
    this.#goToPlace(placeIn(begun?.place) ?? placeAt(this.page));
    this.#listen();
    saysUnsaved(() => !this.#isDone && !!this.#draft, this.over);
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
    // Whoever looks at it again hears at once what was saved meanwhile, also by themselves in another tab.
    document.addEventListener("visibilitychange", () => (document.hidden ? this.#keep() : this.#beat()), { signal });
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
    void this.#save(true);
  }

  // --- What is not saved yet ---

  /** Something in the text or in the title is another one now. */
  changed(): void {
    this.#isDone = false;
    this.#changes++;
    clearTimeout(this.#keeping);
    this.#keeping = setTimeout(() => this.#keep(), PAUSE);
    this.#tellNewer();
  }

  /** The caret, or what is in sight, is somewhere else now. */
  moved(): void {
    clearTimeout(this.#keeping);
    this.#keeping = setTimeout(() => this.#keep(), PAUSE);
  }

  /** Where one wrote last in what was begun, or where one was reading the page. */
  #goToPlace(place: Place | undefined): void {
    if (!place) return;
    this.#sheet.goTo(place);
    this.#place = place;
  }

  /** Keeps where they are for the page, which shows that place when they come back to it. */
  #notePlace(): void {
    // A screen that is gone says nothing of it any more, and the page may have taken what was kept.
    if (!this.box.isConnected) return;
    this.#place = this.#sheet.place() ?? this.#place;
    if (this.#place) keepPlace(this.page, this.#place, "writer");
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
  /** What the page is called for whoever has written in it. */
  get #called(): string {
    return this.#title.value.trim() || this.#title.defaultValue;
  }

  #keep(): void {
    clearTimeout(this.#keeping);
    this.#notePlace();
    if (this.#isDone) return;
    const [draft, before] = [this.#draft, draftAt(this.name)];
    const place = this.#place && { place: this.#place };
    if (!draft) dropDraft(this.name);
    // What stands there as it was keeps its time. Only the place in it is another one.
    else if (!isAlike(draft, before)) keepDraft(this.name, { ...draft, ...place });
    else if (place && JSON.stringify(place.place) !== JSON.stringify(before?.place))
      keepDraft(this.name, { ...before!, ...place });
  }

  /** Goes on with what they had written before, and says so. */
  #takeUp(draft: Draft): void {
    this.#title.value = draft.title ?? this.#title.defaultValue;
    this.#sheet.takeUp(draft);
    // The site has all of it by now. Only where they were in it is still of use.
    if (!this.#draft) dropDraft(this.name);
    else this.say("kept", { words: t.kept(timeOf(draft.at)), act: { says: t.drop, does: () => this.#drop() } });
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
    if (this.#begun) stillBegun(this.#begun);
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

  /** The button, or Enter in a field of the form: whoever is done saves, and is led back to the page. */
  #submitted(event: SubmitEvent): void {
    event.preventDefault();
    void this.#save(false);
  }

  /** `stays`: one goes on writing here. `isOn`: it follows a save at once, and the line goes on saying so. */
  async #save(stays: boolean, isOn = false): Promise<void> {
    if (this.#isSaving) {
      // A press that comes while a save is on its way is done after it, or the words written since would wait here
      // under a line that says "Saved". The button, which leads back to the page, counts for more than the keys.
      this.#next = this.#next === false ? false : stays;
      return;
    }
    if (this.#sheet.isChoosing()) return;
    if (stays && !this.#draft) {
      this.say("saving", { words: t.nothingNew });
      return;
    }
    this.#isSaving = true;
    // The press is answered at once, where it leads to. The words come when it takes long.
    this.#saves.ariaBusy = "true";
    const saving = () => this.say("saving", { words: t.saving, isUrgent: true });
    if (isOn) saving();
    else this.say("saving");
    const late = isOn ? undefined : setTimeout(saving, SHORT);
    const title = this.#newTitle;
    let answer = await this.#send(title);
    // Others have changed the same lines, and more was written here since the press. The sides to choose from would be
    // those of the text as it went: whoever chose one would lose the rest. So the site is asked again, with all of it,
    // once the writing rests.
    while (answer?.status === 409 && clashIn(answer)?.by && this.#sheet.hasGoneOn() && !this.over.aborted) {
      await this.#rested();
      answer = await this.#send(title);
    }
    clearTimeout(late);
    this.#isSaving = false;
    this.#saves.ariaBusy = null;
    this.say("saving");
    if (answer?.ok && !isSignedOut(answer)) this.#saved(JSON.parse(answer.text) as Saved, stays, title);
    else this.#refused(answer, stays);
  }

  /** Saves what stands in the sheet now. The version that it goes back to is another one after each try. */
  async #send(title: string | undefined): Promise<Answer | undefined> {
    const save = () =>
      this.#sheet.save({ base_version: this.#sheet.base, merge: true, ...(title !== undefined && { title }) });
    let answer = await save();
    for (let i = 0; i < RACES && wasOvertaken(answer); i++) answer = await save();
    return answer;
  }

  /** Resolves when nothing was written for a moment. */
  #rested(): Promise<void> {
    return new Promise((done) => {
      const wait = (before: number) =>
        setTimeout(() => (this.#changes === before ? done() : wait(this.#changes)), REST);
      wait(this.#changes);
    });
  }

  /** `title` is the one that went to the site, if it was another one. */
  #saved(now: Saved, stays: boolean, title: string | undefined): void {
    const isAway = this.over.aborted;
    if (title !== undefined) {
      if (!isAway) document.title = document.title.replace(this.#title.defaultValue, title);
      this.#title.defaultValue = title;
    }
    this.#latest = Math.max(this.#latest, now.version);
    if (now.version > 1) this.#forgetBegun();
    this.#sheet.saved(now);
    // What was written while it was on its way is kept, and goes back to what is saved now.
    clearTimeout(this.#keeping);
    this.#isDone = false;
    this.#keep();
    // Whoever has given it up meanwhile has given up what came after the press as well.
    if (this.#farewell) dropDraft(this.name);
    const isLeft = !!this.#draft && !this.#farewell;
    this.#isDone = !isLeft;
    this.say("kept");
    this.#tellNewer();
    const next = this.#next;
    this.#next = undefined;
    if (isAway) this.#savedAway(now, isLeft);
    // They have pressed again since, and there is more by now: that is saved as well, the way they pressed.
    else if (next !== undefined && isLeft) void this.#save(next, true);
    else this.#savedHere(now, isLeft || (stays && next !== false), isLeft);
  }

  /** Nobody is led away from what they are still writing, and nothing is called saved that waits here. */
  #savedHere(now: Saved, stays: boolean, isLeft: boolean): void {
    this.#notePlace();
    if (!stays) return void goTo(now.to, "replace");
    const saved = (now.merged ? t.savedWithOthers : t.savedAt)(timeOf(Date.now()));
    this.say("saving", { words: isLeft ? t.sinceNot(saved) : saved });
  }

  /**
   * The site has saved it for somebody who is on another screen by now. They stay there, and are told. Only the page
   * itself shows what is saved, as it does to whoever has waited here for that.
   */
  #savedAway(now: Saved, isLeft: boolean): void {
    this.#sheet.end();
    tellDrafts();
    if (isLeft) this.#sayKept(t.stays);
    else if (location.pathname === `/a/${this.page}` && !location.search) goTo(now.to, "replace");
    else say(t.savedThere(this.#called));
  }

  #refused(answer: Answer | undefined, stays: boolean): void {
    // It is kept as it is now, whatever comes of it. What they pressed meanwhile was not meant for this.
    this.#next = undefined;
    this.#keep();
    if (this.over.aborted) {
      this.#sheet.end();
      // What they have given up is as they wanted it, and they hear that now.
      if (this.#farewell) this.#farewell();
      else this.#sayKept(t.notSavedThere);
      return;
    }
    if (answer?.status !== 409 || !this.#clash(answer))
      this.say("saving", { ...this.#why(answer, stays), isUrgent: true });
  }
  #why(answer: Answer | undefined, stays: boolean): Line {
    if (!answer) return { words: t.notReached, act: { says: t.again, does: () => this.#save(stays) } };
    if (answer.moved) {
      const there = movedTo(answer.moved);
      const act = { says: MOVED_WORDS[lang].open, does: () => window.open(there, "_blank", "noopener") };
      return { words: MOVED_WORDS[lang].unsaved(hostOf(answer.moved)), act };
    }
    if (!isSignedOut(answer)) return { words: refusalWords(answer.status, answer.text, lang, answer.refused) };
    return { words: t.signedOut, act: { says: t.signIn, does: () => location.assign(signInAt()) } };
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
    if (this.#stub?.mayRemove) return void this.#takeAway(this.#stub, link as HTMLElement);
    this.#notePlace();
    const draft = this.#draft;
    this.#isDone = true;
    dropDraft(this.name);
    const stub = this.#stub;
    if (draft)
      this.#farewell = () =>
        say(
          t.dropped,
          wayBack(t.undo, () => keepDraft(this.name, draft), this.page),
        );
    else if (stub) this.#farewell = () => sayStays(stub);
    goTo(`/a/${this.page}`, "replace");
  }

  /** The page as it was begun, while nobody has saved anything in it. */
  get #stub(): Begun | undefined {
    return this.#begun && this.#latest === 1 ? { ...this.#begun, title: this.#title.defaultValue } : undefined;
  }
  #forgetBegun(): void {
    this.#begun = undefined;
    forgetBegun(this.page);
  }

  /** Whoever gives up a page that they have just begun has not wanted it: it goes, with what was written in it. */
  async #takeAway(stub: Begun, link: HTMLElement): Promise<void> {
    // The press is answered at once, and a second one does nothing.
    if (this.#isSaving || link.ariaBusy === "true") return;
    link.ariaBusy = "true";
    const draft = this.#draft;
    const isGone = await takeAway(stub);
    link.ariaBusy = null;
    if (!isGone || this.over.aborted) return;
    this.#isDone = true;
    dropDraft(this.name);
    this.#farewell = () => sayGone(stub, () => draft && keepDraft(this.name, draft));
    goTo(stub.list, "replace");
  }

  #left(): void {
    this.#keep();
    clearTimeout(this.#beating);
    if (this.#begun) stillBegun(this.#begun);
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
    // A save that is on its way is not saved yet, nor is it only kept here: what the site answers says which, and
    // until then the text is still needed, for what was written after the press.
    if (!this.#isSaving) this.#sheet.end();
    // Only the page itself shows where they wrote. Whoever comes to it later, from elsewhere, begins at its top.
    if (location.pathname !== `/a/${this.page}`) forgetPlace(this.page);
    const stub = this.#stub;
    if (this.#isSaving) say(t.savingThere(this.#called));
    else if (this.#farewell) this.#farewell();
    else if (isKept) this.#sayKept(t.stays);
    // Nothing was written in a page that was begun just now: it is still there, and that is said.
    else if (stub && !this.#isDone) sayStays(stub);
  }

  /** Says on another screen what is still here of this page, with the way back to it. */
  #sayKept(words: (title: string) => string): void {
    say(
      words(this.#called),
      wayBack(t.goOn, () => {}, this.page),
    );
  }
}

const isAlike = (one: Draft, other: Draft | undefined): boolean =>
  JSON.stringify({ ...one, at: 0, place: 0 }) === JSON.stringify({ ...other, at: 0, place: 0 });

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
