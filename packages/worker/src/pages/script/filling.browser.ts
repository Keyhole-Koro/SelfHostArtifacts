/**
 * The fields of a Markdown page are filled in where it is read (render/doc/fill.browser.ts), and saved by themselves: a
 * moment after the typing stops, and when the reader leaves. Each save makes a new version, which the site merges with
 * what others have saved meanwhile, as it does for the editor (pages/editing.ts). The line under the page says how it went.
 */
import { takeLine } from "../../render/frame/line.browser.ts";
import type { Arrived, ToEditor } from "../../render/messages.ts";
import { make } from "../../ui/dom.browser.ts";
import { say } from "../../ui/frame/toast.browser.ts";
import type { Lang } from "../../ui/lang.ts";
import { type Answer, isSignedOut, post } from "../../ui/reach.browser.ts";
import type { Open, Stage } from "./stage.browser.ts";
import type { Line } from "./strip.browser.ts";
import { PAGE_SCRIPT_WORDS } from "./words.ts";

const t = PAGE_SCRIPT_WORDS[document.documentElement.lang as Lang];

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
});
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
  /** Who has changed the same lines, */
  by?: string;
  /** and in which version. */
  current_version?: number;
}
function readIn(answer: Answer | undefined): Saved {
  try {
    return JSON.parse(answer?.text ?? "{}") as Saved;
  } catch {
    return {}; // Something between here and the site has answered.
  }
}

class Filling {
  readonly #stage: Stage;
  readonly #open: Open;
  readonly #page: string;
  readonly #title: string;
  readonly #tell: (message: ToEditor) => void;
  /** The version that the text in the page is from. */
  #base: number;
  /** That text with what is filled in, while it waits to be saved. */
  #text: string | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #isSaving = false;
  #isSure = false;
  #hasSaved = false;
  /** Others have saved something in the same instant so many times. */
  #races = 0;
  /** The same page was opened in the frame once more. It has no fields to fill in, so what waits is only here. */
  #isReopened = false;
  /** Nothing is saved any more: the reader has to open the page anew. */
  #isStopped = false;

  constructor(stage: Stage, open: Open) {
    this.#stage = stage;
    this.#open = open;
    ({ page: this.#page, title: this.#title } = stage.about);
    this.#base = open.version;
    const { frame, token, over } = open;
    const reopened = () => {
      this.#isReopened = true;
      if (this.#text !== undefined) void this.save();
      else if (!this.#isSaving && !this.#isStopped) this.#stop(t.openedAgain);
    };
    this.#tell = takeLine(frame, token, (message) => this.#hear(message), reopened, over);
    this.#tell({ type: "artifact:fill-on", version: this.#base });
    over.addEventListener("abort", () => this.#leave());
  }

  /** The browser may give up what is on its way, or it is not even that. */
  get mayBeLost(): boolean {
    return this.#text !== undefined || (this.#isSaving && !this.#isSure);
  }
  get #isLeft(): boolean {
    return this.#open.over.aborted;
  }
  #say(line?: Line): void {
    if (!this.#isLeft) this.#stage.strip.say("filling", line);
  }
  #later(ms: number): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.save(), ms);
  }

  #hear({ type, version, markdown, count }: Arrived): void {
    if (type === "artifact:fill-stale") {
      this.#text = undefined;
      this.#stop(t.otherFields);
    }
    if (type !== "artifact:fill-change" || version !== this.#base || this.#isStopped) return;
    if (typeof markdown !== "string" || !Number.isInteger(count)) return;
    if (count) {
      fillings.add(this);
      this.#text = markdown;
      this.#say({ words: t.saving, isUrgent: true });
      this.#later(PAUSE);
    } else {
      this.#text = undefined;
      clearTimeout(this.#timer);
      if (!this.#isSaving) this.#say(this.#hasSaved ? { words: t.saved } : undefined);
    }
  }

  async save(): Promise<void> {
    clearTimeout(this.#timer);
    const markdown = this.#text;
    if (markdown === undefined || this.#isSaving || this.#isStopped) return;
    const body = JSON.stringify({ base_version: this.#base, markdown, merge: true, autosave: true });
    this.#text = undefined;
    this.#isSaving = true;
    this.#isSure = new Blob([body]).size < SURE;
    this.#say({ words: t.saving, isUrgent: true });
    const answer = await post(`/a/${this.#page}/edit`, (token) => ({
      headers: { "x-csrf": token, "content-type": "application/json" },
      body,
      keepalive: this.#isSure,
    }));
    this.#isSaving = false;
    const saved = readIn(answer);
    if (answer?.ok && saved.version) this.#saved(saved.version, markdown, saved.markdown);
    else this.#failed(answer, saved, markdown);
    if (this.#isLeft && !this.mayBeLost) fillings.delete(this);
  }

  /** `merged` is the text that is saved now, if it is another one than this. */
  #saved(version: number, markdown: string, merged: string | undefined): void {
    this.#hasSaved = true;
    this.#races = 0;
    if (this.#text !== undefined && (this.#isLeft || this.#isReopened)) {
      // It was written while this was on its way, and has all of that in it. What others have changed it has not, which
      // the site merges with it.
      if (merged === undefined) this.#base = version;
      void this.save();
      return;
    }
    this.#base = version;
    // What was written meanwhile is a change of the old text. The page sends it again, as one of the text that is saved.
    this.#text = undefined;
    if (this.#isReopened) this.#stop(t.openedAgain);
    if (this.#isReopened || this.#isLeft) return;
    this.#open.version = version;
    this.#tell({ type: "artifact:fill-saved", version, markdown: merged ?? markdown });
    // The fields show what others have filled in. What they have changed around them does not show.
    if (merged === undefined) this.#say({ words: t.saved });
    else this.#say({ words: t.savedWithOthers, act: { says: t.show, does: () => this.#stage.showLatest() } });
  }

  #failed(answer: Answer | undefined, { error, by, current_version }: Saved, markdown: string): void {
    this.#text ??= markdown;
    const act = { says: t.tryAgain, does: () => this.save() };
    // Another save has landed in the same instant. The next one is merged with it.
    if (answer?.status === 409 && by === undefined && this.#races++ < 2) this.#later(0);
    else if (answer?.status === 409) this.#stop(t.clash(Number(current_version), by ?? ""));
    else if (answer && isSignedOut(answer)) this.#stop(t.signedOut, () => location.reload());
    else if (!this.#isLeft) this.#say({ words: error ?? t.unreachable, act, isUrgent: true });
    else if (answer) this.#lose();
    else {
      say(t.left(this.#title));
      this.#later(AGAIN);
    }
  }

  #stop(words: string, reload: () => unknown = () => this.#stage.showLatest()): void {
    clearTimeout(this.#timer);
    this.#isStopped = true;
    if (this.#isLeft) this.#lose();
    else this.#say({ words, act: { says: t.reload, does: reload }, isUrgent: true });
  }

  /** The fields are gone, with the page. */
  #leave(): void {
    if (!this.#isStopped) void this.save();
    // Whoever has opened the page anew has read why it was not saved.
    else if (this.#stage.over.aborted) this.#lose();
    if (this.#isStopped || !(this.mayBeLost || this.#isSaving)) fillings.delete(this);
  }

  /** It cannot be saved, and the reader is somewhere else already. They can take the text along. */
  #lose(): void {
    if (this.#text === undefined) return;
    const copy = make("button", { type: "button" }, t.copy);
    copy.dataset["copy"] = this.#text;
    copy.dataset["copied"] = t.copied;
    say(t.lost(this.#title), copy);
    this.#text = undefined;
  }
}

export function fillIn(stage: Stage): void {
  stage.when("opened", () => {
    stage.strip.say("filling");
    if (stage.about.canFill) fillings.add(new Filling(stage, stage.open));
  });
}
