/**
 * What a page in its frame and the screen around it tell each other. The frame is sandboxed and has no origin, so these
 * go by postMessage to "*", and the page itself, which anybody's agent wrote, can send whatever it likes: who listens
 * looks at where a message comes from and at every field (`arrived()` promises only the type).
 */
import type { Target } from "./links.ts";
import type { Texts } from "./preview/page-with.ts";
import type { Pressed } from "./preview/pressed.ts";

/** A place in the frame's own window, in CSS pixels. */
interface Place {
  x: number;
  y: number;
}

/** What a link leads to, and the words on it. */
export type Carried = { label: string } & Target;

/** From the script that every page's frame has (nav.js), and from the PDF screen. */
export type FromFrame =
  | { type: "artifact:ready"; token: string }
  | { type: "artifact:navigate"; path: string }
  | { type: "artifact:paper"; file: string; page?: number }
  /** The place in the page that its address names. With `step` the reader has gone there, and can go back from it. */
  | { type: "artifact:hash"; hash: string; step?: boolean }
  /** How far the page is scrolled, once it rests. */
  | { type: "artifact:spot"; y: number }
  | { type: "artifact:selection"; text: string }
  | { type: "artifact:comment"; id: string }
  | { type: "artifact:touch" }
  /** A key that is for the screen, as the page has done nothing with it. */
  | { type: "artifact:key"; key: "Escape" | "/" }
  | ({ type: "artifact:carry"; item: Carried } & Place)
  | ({ type: "artifact:carry-move" | "artifact:carry-drop" } & Place)
  | ({ type: "artifact:carry-cancel" } & Partial<Place>)
  | { type: "artifact:ran-out" }
  /** In the preview of a page that somebody is changing. */
  | ({ type: "artifact:pressed" } & Pressed)
  /** With a port: the line on which an editor or the fields of a page and the screen talk alone. */
  | { type: "artifact:line"; token: string };

/** To the script in the frame. */
export type ToFrame =
  | { type: "artifact:highlight"; quotes: { id: string; text: string }[] }
  | { type: "artifact:focus"; id: string }
  | { type: "artifact:hash"; hash: string }
  /** The screen keeps the reader's place in this page, and they were here the last time. */
  | { type: "artifact:spot"; y?: number | undefined }
  | { type: "artifact:carry-off"; off: boolean }
  /** To the preview: which file it shows, and the texts of that and of all that are others now. */
  | { type: "artifact:preview"; page: string; texts: Texts };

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

export function arrived(data: unknown): Arrived | undefined {
  const type = typeof data === "object" && data !== null && "type" in data ? data.type : undefined;
  return typeof type === "string" && type.startsWith("artifact:") ? (data as Arrived) : undefined;
}
