/**
 * What a page in its frame and the screen around it tell each other. The frame is sandboxed and has no origin, so these
 * go by postMessage to "*", and the page itself, which anybody's agent wrote, can send whatever it likes: who listens
 * looks at where a message comes from and at every field (`arrived()` promises only the type).
 */
import type { Target } from "./links.ts";
import type { Texts } from "./preview/page-with.ts";
import type { Place as InWords, Pressed } from "./preview/pressed.ts";

/** A place in the frame's own window, in CSS pixels. */
interface Place {
  x: number;
  y: number;
}

/** A box there. */
export interface Box extends Place {
  width: number;
  height: number;
}

/** A passage of the page that a thread of comments is about. */
export interface Quote {
  /** The thread. */
  id: string;
  text: string;
  /** How many comments are about these words. From two on the page shows the number. */
  count: number;
  /** What the passage is called behind its own words, for whoever hears the page: " (2 comments)". */
  label: string;
}

/** In the place of a thread: the passage that somebody is about to comment on. No comment has such an id. */
export const DRAFT = "+";

/** The most letters that a passage has. */
export const LONGEST = 500;

/** What a link leads to, and the words on it. */
export type Carried = { label: string } & Target;

/** From the script that every page's frame has (nav.js), and from the PDF screen. */
export type FromFrame =
  /**
   * The page is in its frame: from now on it says itself what there is to wait for. A page says `at` which of its files
   * that is, as the address of the frame has it (path and query).
   */
  | { type: "artifact:here"; at?: string }
  | { type: "artifact:ready"; token: string }
  | { type: "artifact:navigate"; path: string }
  | { type: "artifact:paper"; file: string; page?: number }
  /** The place in the page that its address names. With `step` the reader has gone there, and can go back from it. */
  | { type: "artifact:hash"; hash: string; step?: boolean }
  /**
   * The reader wants to go to another file of the page, by a link in it: the path and query of that, and the place in it.
   * The step that leads back from there is the screen's (as with `artifact:hash` and `step`). The frame goes there once
   * the screen has answered (`artifact:go`): a browser that does both at once may lose the message, or the step.
   */
  | { type: "artifact:file"; at: string; hash: string }
  /** How far the page is scrolled, once it rests or is asked, and the first words that are seen there. None at its top. */
  | { type: "artifact:spot"; y: number; place?: InWords | undefined }
  /** What is selected, and where its first line and its last one are. */
  | { type: "artifact:selection"; text: string; first?: Box; last?: Box }
  /** A marked passage was pressed: the thread that it is about. */
  | { type: "artifact:comment"; id: string }
  /**
   * The words that the reader is about to comment on, as the page has marked them: more than was selected, where the
   * same words stand earlier in the page too. A passage is kept by its words, and found where they stand first. More
   * was selected than a passage can be long (`LONGEST`): it is `cut`. Without that, nothing is known of it: the reader
   * goes on with words that the screen has kept.
   */
  | { type: "artifact:passage"; text: string; cut?: boolean }
  /**
   * Where the passage of the open card is now: its last line, and how far up its first one begins. Without all of
   * them the passage is not in the page.
   */
  | ({ type: "artifact:place"; id: string; top?: number } & Partial<Box>)
  /** A press in the page that is not on the passage of the open card. */
  | { type: "artifact:elsewhere" }
  | { type: "artifact:touch" }
  /** A key that is for the screen, as the page has done nothing with it. */
  | { type: "artifact:key"; key: "Escape" | "/" }
  | ({ type: "artifact:carry"; item: Carried } & Place)
  | ({ type: "artifact:carry-move" | "artifact:carry-drop" } & Place)
  | ({ type: "artifact:carry-cancel" } & Partial<Place>)
  /**
   * From the screen of a PDF, once it rests: the page of the PDF that the reader is at, and how large that is drawn and
   * how far into it they are (`zoom`, as PdfPlace in links.ts has it).
   */
  | { type: "artifact:pdf-spot"; page: number; zoom: string }
  | { type: "artifact:ran-out" }
  /** In the preview of a page that somebody is changing. */
  | ({ type: "artifact:pressed" } & Pressed)
  /** With a port: the line on which the fields of a page and the screen talk alone. */
  | { type: "artifact:line"; token: string };

/** To the script in the frame. */
export type ToFrame =
  | { type: "artifact:highlight"; quotes: Quote[] }
  | { type: "artifact:focus"; id: string }
  /**
   * A card is open at the passage of this thread, or at what is selected (DRAFT), until another one is named or none: the
   * page marks it stronger and tells where it is (artifact:place). The card needs `room` beside the passage; `below` it
   * is a sheet that covers so much of the page's lower edge. When it closes, the `keys` may go back to the passage.
   * `words` are those of a comment that was begun: where nothing is selected, as in a page that has loaded anew, they
   * are the passage.
   */
  | {
      type: "artifact:card";
      id?: string | undefined;
      room?: number;
      below?: boolean;
      keys?: boolean;
      words?: string | undefined;
    }
  | { type: "artifact:hash"; hash: string }
  /** The screen has heard to which file the reader goes (artifact:file). */
  | { type: "artifact:go" }
  /** The reader has looked for these words, and comes to the page for them: it shows where they are, once. */
  | { type: "artifact:find"; words: string[] }
  /** The keys are the page's again, after a press on the screen around it: they go on in what had them before. */
  | { type: "artifact:keys" }
  /**
   * The screen keeps the reader's place in this page, and they were here the last time: so far down, or, for whoever
   * comes from writing in it, where these words are. With `files` it keeps the file of the page that they are in as
   * well, and takes the steps from one file to another.
   */
  | { type: "artifact:spot"; y?: number | undefined; place?: InWords | undefined; files?: boolean }
  /** Asks where the reader is now (artifact:spot), without waiting until the page rests. */
  | { type: "artifact:where" }
  | { type: "artifact:carry-off"; off: boolean }
  /** To the preview: which file it shows, and the texts of that and of all that are others now. */
  | { type: "artifact:preview"; page: string; texts: Texts };

/** A field that the reader and somebody else have both filled in: which one, what for, and what each of them wrote. */
export interface HeldField {
  /** Its place among the fields of the text. */
  number: number;
  label: string;
  theirs: string;
  mine: string;
}

/**
 * On the line, from the fields of a page that is being filled in. `held` are the fields that somebody else has filled in
 * too: what the reader wrote there is not in the text, and waits in the page until they have said which one stays.
 */
export type FromFields =
  | { type: "artifact:fill-change"; version: number; count: number; markdown: string; held?: HeldField[] }
  | { type: "artifact:fill-stale" };

/**
 * On the line, to them. `sent` is the text that the reader's own save had, when it is a save of theirs that has made
 * this version: what stands in a field now may be what they wrote a moment ago. The last says which one stays in the
 * fields that are held.
 */
export type ToFields =
  | { type: "artifact:fill-on"; version: number }
  | { type: "artifact:fill-saved"; version: number; markdown: string; sent?: string }
  | { type: "artifact:fill-choose"; take: "mine" | "theirs" };

export type Message = FromFrame | ToFrame | FromFields | ToFields;

/** A message as it arrives: one of ours by its type, with fields that nobody has looked at yet. */
export type Arrived = { type: Message["type"] } & Partial<Record<string, unknown>>;

export function arrived(data: unknown): Arrived | undefined {
  const type = typeof data === "object" && data !== null && "type" in data ? data.type : undefined;
  return typeof type === "string" && type.startsWith("artifact:") ? (data as Arrived) : undefined;
}
