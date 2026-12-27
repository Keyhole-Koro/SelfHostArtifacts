/**
 * The fields of a Markdown page are filled in where it is read (render/doc/fill.browser.ts), and saved by themselves: a
 * moment after the typing stops, and when the reader leaves. Each save makes a new version, which the site puts together
 * with what others have saved meanwhile, field by field (pages/merging.ts): two who fill in different fields never
 * collide. The line under the page says how it went.
 *
 * Only where somebody else has filled in the same field, the line asks which one stays. Until the reader has said so,
 * what they wrote there waits in the page, nothing is saved over what the other one wrote, and all else is saved as ever.
 *
 * Whoever is signed out meanwhile loses nothing: what they have filled in is kept on this device, as a comment or the
 * text of an editor is, and is saved once they have signed in: at the next press where they are, if that was in
 * another tab, or when the page is opened again.
 */

import { fieldsIn, filledInto, withValues } from "../../render/doc/fields.ts";
import { takeLine } from "../../render/frame/line.browser.ts";
import type { Arrived, HeldField, ToFields } from "../../render/messages.ts";
import { make } from "../../ui/dom.browser.ts";
import { say } from "../../ui/frame/toast.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { movedTo, saysUnsaved } from "../../ui/moved.browser.ts";
import { MOVED_WORDS } from "../../ui/moved-words.ts";
import { type Answer, isSignedOut, post, signInAt } from "../../ui/reach.browser.ts";
import { draftAt, dropDraft, keepDraft } from "../editor/drafts.browser.ts";
import type { Open, Stage } from "./stage.browser.ts";
import type { Line } from "./strip.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const lang = document.documentElement.lang as Lang;
const t = PAGE_SCRIPT_WORDS[lang];

/** So long after the last key it is saved. */
const PAUSE = 1_500;
/** So long after the reader has left it is sent once more, if the site could not be reached. */
const AGAIN = 30_000;
/** What has fewer bytes than this, the browser goes on sending when its tab is closed. */
const SURE = 60_000;

/** Those that are open, and those that have something left to save. */
const fillings = new Set<Filling>();
const saveAll = () => {
  for (const one of fillings) void one.save();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) saveAll();
  // Whoever has signed in in another tab meanwhile looks at this one again.
  else for (const one of fillings) one.lookAgain();
});
saysUnsaved(() => [...fillings].some((one) => one.mayBeLost));
addEventListener("pagehide", saveAll);
addEventListener("online", saveAll);
// The browser asks before it closes the tab only when something may not arrive.
addEventListener("beforeunload", (event) => {
  saveAll();
  if ([...fillings].some((one) => one.mayBeLost)) event.preventDefault();
});

/** What the site says to a save. */
interface Saved {
  version?: number;
  /** The text that is saved now, if others had changed something too. */
  markdown?: string;
  error?: string;
  /** Who has changed the same lines, or filled in the same `fields`, */
  by?: string;
  /** and in which version. */
  current_version?: number;
  fields?: number[];
}
function readIn(answer: Answer | undefined): Saved {
  try {
    return JSON.parse(answer?.text ?? "{}") as Saved;
  } catch {
    return {}; // Something between here and the site has answered.
  }
}

/** What is kept on this device of a text that could not be saved: the text with what was filled in. */
interface KeptText {
  markdown: string;
}

/** A value as it is named in a line: the whole of it stands in the version that has it. */
const short = (value: string): string => (value.length > 40 ? `${value.slice(0, 40)}…` : value);

class Filling {
  readonly #stage: Stage;
  readonly #open: Open;
  readonly #page: string;
  readonly #title: string;
  readonly #tell: (message: ToFields) => void;
  /** The version that the text in the page is from. */
  #base: number;
  /** That text with what is filled in, while it waits to be saved. */
  #text: string | undefined;
  /** The text of that version, once the site has told it. */
  #now: string | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isSaving = false;
  #isSure = false;
  /** How the last save went, which is said as long as there is nothing else to say. */
  #lastSaved: Line | undefined;
  /** Others have saved something in the same instant so many times. */
  #races = 0;
  /** The same page was opened in the frame once more. It has no fields to fill in, so what waits is only here. */
  #isReopened = false;
  /** Nothing is saved any more: the reader has to open the page anew. */
  #isStopped = false;
  /** The fields that somebody else has filled in too, while the reader is asked which one stays. */
  #held: HeldField[] | undefined;
  /** Who that was, if the site has said so. */
  #by = "";
  /** What the page tells next is saved without waiting for more: the reader has waited for it already. */
  #isDue = false;
  /** Under this name the device keeps what could not be saved because the reader was signed out. Empty: it keeps nothing. */
  readonly #name: string;
  /** The reader is signed out, as far as the site has said: what waits is kept on this device. */
  #isOut = false;
  /** What was kept so before the page was opened, and the version that it was filled into. It is saved first. */
  #before: { base: number; markdown: string } | undefined;

  constructor(stage: Stage, open: Open) {
    this.#stage = stage;
    this.#open = open;
    ({ page: this.#page, title: this.#title } = stage.about);
    this.#base = open.version;
    const { frame, token, over } = open;
    const reopened = () => {
      this.#isReopened = true;
      if (this.#text !== undefined) void this.save();
      // What the reader is asked stays: the fields are gone, and what they wrote there is only here now.
      else if (!this.#isSaving && !this.#isStopped && !this.#held) this.#stop(t.openedAgain);
    };
    this.#tell = takeLine(frame, token, (message) => this.#hear(message), reopened, over);
    this.#tell({ type: "artifact:fill-on", version: this.#base });
    over.addEventListener("abort", () => this.#leave());
    this.#name = stage.box.dataset["fillKept"] ?? "";
    const before = this.#name ? draftAt<KeptText>(this.#name) : undefined;
    if (before?.body) {
      this.#before = { base: before.base, markdown: before.body.markdown };
      void this.save();
    }
  }

  /** The browser may give up what is on its way, or it is not even that. */
  get mayBeLost(): boolean {
    // What the device keeps for a reader who is signed out is not lost with the tab.
    if (this.#isOut && !this.#before) return false;
    return this.#text !== undefined || (this.#isSaving && !this.#isSure);
  }
  /** The reader looks at the page again. If they have signed in elsewhere meanwhile, what waits can go. */
  lookAgain(): void {
    if (this.#isOut && !this.#isLeft) void this.save();
  }
  get #isLeft(): boolean {
    return this.#open.over.aborted;
  }
  #say(line?: Line): void {
    if (!this.#isLeft) this.#stage.strip.say("filling", line);
  }
  /** How the saving goes. What the reader is asked stays in its place. */
  #sayHow(line?: Line): void {
    this.#say(this.#held ? this.#question(this.#held) : line);
  }
  #later(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.save(), ms);
  }

  #hear({ type, version, markdown, count, held }: Arrived): void {
    if (type === "artifact:fill-stale") {
      this.#text = undefined;
      this.#stop(t.otherFields);
    }
    if (type !== "artifact:fill-change" || version !== this.#base || this.#isStopped) return;
    if (typeof markdown !== "string" || !Number.isInteger(count)) return;
    this.#held = Array.isArray(held) && held.length ? (held as HeldField[]) : undefined;
    if (count) {
      fillings.add(this);
      this.#text = markdown;
      if (this.#isOut && !this.#before) this.#keep(markdown);
      else this.#sayHow({ words: t.saving, isUrgent: true });
      this.#later(this.#isDue ? 0 : PAUSE);
    } else {
      this.#text = undefined;
      clearTimeout(this.#timer);
      if (!this.#isSaving) this.#sayHow(this.#lastSaved);
    }
    this.#isDue = false;
  }

  /** Which one stays in the fields that somebody else has filled in too. */
  #question([first, ...more]: HeldField[]): Line {
    const choose = (take: "mine" | "theirs") => () => {
      this.#isDue = true;
      if (take === "theirs") this.#lastSaved = { words: t.tookTheirs(this.#by) };
      if (this.#isReopened) this.#chosen(take === "mine");
      else this.#tell({ type: "artifact:fill-choose", take });
    };
    return {
      words: t.sameField(this.#by, first!.label, short(first!.theirs), more.length),
      act: { says: t.keepMine, does: choose("mine") },
      or: { says: t.takeTheirs(this.#by), does: choose("theirs") },
      isUrgent: true,
    };
  }

  /** The reader has said which one stays, of a page whose fields are gone: what they wrote is put into the text here. */
  #chosen(isMine: boolean): void {
    if (this.#isSaving) return; // the question is still there afterwards
    const [now, held = []] = [this.#now, this.#held];
    this.#held = undefined;
    if (isMine && now !== undefined) {
      fillings.add(this);
      this.#text = withValues(now, fieldsIn(now), new Map(held.map(({ number, mine }) => [number, mine])));
      void this.save();
    } else this.#stop(t.openedAgain);
  }

  async save(): Promise<void> {
    clearTimeout(this.#timer);
    // What was kept before the page was opened goes first. What is filled in meanwhile is a change of what it makes.
    const before = this.#before;
    const markdown = before?.markdown ?? this.#text;
    if (markdown === undefined || this.#isSaving || this.#isStopped) return;
    const body = JSON.stringify({ base_version: before?.base ?? this.#base, markdown, merge: true, autosave: true });
    if (!before) this.#text = undefined;
    this.#isSaving = true;
    this.#isSure = new Blob([body]).size < SURE;
    this.#sayHow({ words: t.saving, isUrgent: true });
    const answer = await post(`/a/${this.#page}/edit`, (token) => ({
      headers: { "x-csrf": token, "content-type": "application/json" },
      body,
      keepalive: this.#isSure,
    }));
    this.#isSaving = false;
    const saved = readIn(answer);
    if (answer?.ok && saved.version) {
      this.#kept();
      this.#saved(saved.version, markdown, saved.markdown);
    } else if (before) this.#notBrought(answer, saved, markdown);
    else this.#failed(answer, saved, markdown);
    if (this.#isLeft && !this.mayBeLost) fillings.delete(this);
  }

  /** `merged` is the text that is saved now, if it is another one than this. */
  #saved(version: number, markdown: string, merged: string | undefined): void {
    // The fields show what others have filled in. What they have changed around them does not show.
    const show = { says: t.show, does: () => this.#stage.showLatest() };
    this.#lastSaved = merged === undefined ? { words: t.saved } : { words: t.savedWithOthers, act: show };
    this.#now = merged ?? markdown;
    this.#races = 0;
    if (this.#text !== undefined && (this.#isLeft || this.#isReopened)) {
      // It was written while this was on its way, and has all of that in it. What others have changed it has not: it
      // goes into the text that is saved now, field by field. Or the site would take what the reader has saved a moment
      // ago for somebody else's. Where that cannot be done, the site merges it with the text that it was written in.
      const later = merged === undefined ? undefined : filledInto(markdown, this.#text, merged);
      if (later && !later.clashes.length) this.#text = later.text;
      if (merged === undefined || later?.clashes.length === 0) this.#base = version;
      void this.save();
      return;
    }
    this.#base = version;
    // What was written meanwhile is a change of the old text. The page sends it again, as one of the text that is saved.
    this.#text = undefined;
    if (this.#isReopened && this.#held) this.#sayHow();
    else if (this.#isReopened) this.#stop(t.openedAgain);
    if (this.#isReopened || this.#isLeft) return;
    this.#open.version = version;
    this.#tell({ type: "artifact:fill-saved", version, markdown: merged ?? markdown, sent: markdown });
    this.#sayHow(this.#lastSaved);
  }

  #failed(answer: Answer | undefined, told: Saved, markdown: string): void {
    const { by, current_version } = told;
    const isSameField = answer?.status === 409 && told.fields && typeof told.markdown === "string" && current_version;
    // Only the fields of the page as it stands there can be asked about.
    if (isSameField && !this.#isLeft && !this.#isReopened) this.#clashed(current_version, told.markdown!, by);
    else this.#refused(answer, told, markdown);
  }

  #refused(answer: Answer | undefined, { error, by, current_version }: Saved, markdown: string): void {
    this.#text ??= markdown;
    const act = this.#wayOn(answer);
    // Another save has landed in the same instant. The next one is merged with it.
    if (answer?.status === 409 && by === undefined && this.#races++ < 2) this.#later(0);
    else if (answer?.status === 409) this.#stop(t.clash(Number(current_version), by ?? ""));
    else if (answer && isSignedOut(answer)) this.#signedOut(this.#text);
    else if (!this.#isLeft) this.#say({ words: error ?? t.unreachable, act, isUrgent: true });
    else if (answer) this.#lose();
    else {
      say(t.left(this.#title));
      this.#later(AGAIN);
    }
  }

  /** What can be done about it when nothing was saved. Where the site is not any more, trying again is of no use. */
  #wayOn(answer: Answer | undefined): NonNullable<Line["act"]> {
    const moved = answer?.moved;
    return moved
      ? { says: MOVED_WORDS[lang].open, does: () => window.open(movedTo(moved), "_blank", "noopener") }
      : { says: t.tryAgain, does: () => this.save() };
  }

  // --- Signed out meanwhile ---

  /**
   * Nothing stops: the device keeps the text, and the next save goes when the reader has signed in. Where it can keep
   * nothing, they are told to take along what they wrote, as before.
   */
  #signedOut(markdown: string): void {
    if (!this.#keep(markdown)) {
      this.#stop(t.signedOut, () => location.reload());
      return;
    }
    this.#isOut = true;
    const signIn = { says: t.signIn, does: () => location.assign(signInAt()) };
    const again = { says: t.tryAgain, does: () => this.save() };
    if (this.#isLeft) say(t.keptFor(this.#title));
    else this.#say({ words: t.signedOutKept, act: signIn, or: again, isUrgent: true });
  }

  /** Keeps the text on this device. False: it can keep nothing. */
  #keep(markdown: string): boolean {
    if (!this.#name) return false;
    const base = this.#before?.base ?? this.#base;
    keepDraft(this.#name, { base, at: Date.now(), body: { markdown } satisfies KeptText });
    return draftAt(this.#name) !== undefined;
  }

  /** It is saved: the device has nothing to keep any more. */
  #kept(): void {
    if (this.#name && (this.#isOut || this.#before)) dropDraft(this.#name);
    this.#isOut = false;
    this.#before = undefined;
  }

  /**
   * What was kept before the page was opened could not be saved. The fields of the page do not show it, so nothing can
   * be asked about them: where somebody else has written the same since, the reader takes the text along.
   */
  #notBrought(answer: Answer | undefined, { error, by }: Saved, markdown: string): void {
    const act = this.#wayOn(answer);
    if (answer?.status === 409 && by === undefined && this.#races++ < 2) this.#later(0);
    else if (answer && isSignedOut(answer)) this.#signedOut(markdown);
    else if (answer?.status === 409 || (answer && this.#isLeft)) {
      this.#kept();
      sayWithCopy(t.lost(this.#title), markdown);
    } else if (!this.#isLeft) this.#say({ words: error ?? t.unreachable, act, isUrgent: true });
    else this.#later(AGAIN);
  }

  /**
   * Somebody else has filled in one of the same fields, in the version that is the latest now. The page takes that over:
   * it shows what others have filled in, keeps what the reader wrote, and says in which fields both have written.
   */
  #clashed(version: number, now: string, by = ""): void {
    this.#by = by;
    this.#races = 0;
    this.#now = now;
    this.#base = version;
    this.#open.version = version;
    // What waits is a change of the old text. The page sends it again as one of this, without what is in those fields.
    this.#text = undefined;
    this.#isDue = true;
    this.#tell({ type: "artifact:fill-saved", version, markdown: now });
  }

  #stop(words: string, reload: () => unknown = () => this.#stage.showLatest()): void {
    clearTimeout(this.#timer);
    this.#isStopped = true;
    if (this.#isLeft) this.#lose();
    else this.#say({ words, act: { says: t.reload, does: reload }, isUrgent: true });
  }

  /** The fields are gone, with the page. */
  #leave(): void {
    // What the reader was asked about is not saved over what the other one wrote. They can take it along.
    if (this.#held && this.#stage.over.aborted && !this.#isStopped) {
      const written = this.#held.map(({ label, mine }) => (label ? `${label}: ${mine}` : mine)).join("\n");
      sayWithCopy(t.leftAsked(this.#title, this.#held[0]!.label, this.#held.length - 1), written);
    }
    if (!this.#isStopped) void this.save();
    // Whoever has opened the page anew has read why it was not saved.
    else if (this.#stage.over.aborted) this.#lose();
    if (this.#isStopped || !(this.mayBeLost || this.#isSaving)) fillings.delete(this);
  }

  /** It cannot be saved, and the reader is somewhere else already. They can take the text along. */
  #lose(): void {
    if (this.#text === undefined) return;
    sayWithCopy(t.lost(this.#title), this.#text);
    this.#text = undefined;
  }
}

/** Says what could not be saved to whoever is elsewhere by now, with a button that takes it along. */
function sayWithCopy(words: string, written: string): void {
  const copy = make("button", { type: "button" }, t.copy);
  copy.dataset["copy"] = written;
  copy.dataset["copied"] = t.copied;
  say(words, copy);
}

export function fillIn(stage: Stage): void {
  stage.when("opened", () => {
    stage.strip.say("filling");
    // Only the text that the site itself draws holds the line, and it is the first in a frame that is opened at it.
    // Opened at another file of the page, the frame has nobody whose word is saved (place.browser.ts opens it anew
    // on the way to the text).
    if (stage.about.canFill && stage.file === undefined) fillings.add(new Filling(stage, stage.open));
  });
}
