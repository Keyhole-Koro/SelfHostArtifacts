/**
 * What a page in its frame and the screen around it tell each other. The frame is sandboxed and has no origin, so these
 * go by postMessage to "*", and the page itself, which anybody's agent wrote, can send whatever it likes: who listens
 * looks at where a message comes from and at every field (`arrived()` promises only the type).
 */

/** A place in the frame's own window, in CSS pixels. */
interface Place {
  x: number;
  y: number;
}

/** What a link leads to that can be opened in a paper: a page of the site, or a PDF file of the page in the frame. */
export type Carried = { label: string } & (
  | { page: string; version?: number; hash: string }
  | { pdf: string /** 0 when the link names none. */; page: number }
);

/** From the script that every page's frame has (nav.js), and from the PDF screen. */
export type FromFrame =
  | { type: "artifact:ready"; token: string }
  | { type: "artifact:navigate"; path: string }
  | { type: "artifact:paper"; file: string /** 0 when the link names none. */; page: number }
  | { type: "artifact:hash"; hash: string }
  | { type: "artifact:selection"; text: string }
  | { type: "artifact:comment"; id: string }
  | { type: "artifact:touch" }
  | { type: "artifact:paper-key"; key: "Escape" }
  | ({ type: "artifact:carry"; item: Carried } & Place)
  | ({ type: "artifact:carry-move" | "artifact:carry-drop" } & Place)
  | ({ type: "artifact:carry-cancel" } & Partial<Place>)
  | { type: "artifact:ran-out" }
  /** With a port: the line on which an editor or the fields of a page and the screen talk alone. */
  | { type: "artifact:line"; token: string };

/** To the script in the frame. */
export type ToFrame =
  | { type: "artifact:highlight"; quotes: { id: string; text: string }[] }
  | { type: "artifact:focus"; id: string }
  | { type: "artifact:hash"; hash: string }
  | { type: "artifact:carry-off"; off: boolean };

/** On the line, from an editor or from the fields of a page that is being filled in. */
export type FromEditor =
  | { type: "artifact:markdown"; markdown: string }
  | { type: "artifact:files"; files: Record<string, string> }
  | { type: "artifact:opened"; path: string }
  | { type: "artifact:fill-change"; version: number; count: number; markdown: string }
  | { type: "artifact:fill-stale" };

/** On the line, to them. */
export type ToEditor =
  | { type: "artifact:get" }
  | { type: "artifact:insert"; text: string }
  | { type: "artifact:link"; href: string; text: string }
  | { type: "artifact:set"; markdown: string; mode?: "markdown" }
  | { type: "artifact:get-files" }
  | { type: "artifact:set-files"; files: Record<string, string> }
  | { type: "artifact:open"; path: string }
  | { type: "artifact:preview"; on: boolean }
  | { type: "artifact:root"; root: string }
  | { type: "artifact:fill-on"; version: number }
  | { type: "artifact:fill-saved"; version: number; markdown: string };

export type Message = FromFrame | ToFrame | FromEditor | ToEditor;

/** A message as it arrives: one of ours by its type, with fields that nobody has looked at yet. */
export type Arrived = { type: Message["type"] } & Partial<Record<string, unknown>>;

export const arrived = (data: unknown): Arrived | undefined =>
  typeof data === "object" && data !== null && String((data as Arrived).type).startsWith("artifact:")
    ? (data as Arrived)
    : undefined;
