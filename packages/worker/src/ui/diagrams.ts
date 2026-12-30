/** What a screen says to what draws its diagrams, and what it hears from there. */

/** The document that draws for our own screens (render/diagrams.ts). It stands beside the pages, in the same sandbox. */
export const DIAGRAMS = "/c/!diagrams/frame.html";

/**
 * What a diagram can be written in: flows, plans and the like in words, charts from data, pictures drawn freely, and our
 * own few signs for boxes and screens (render/diagrams/sketch.ts).
 */
export const LANGUAGES = ["mermaid", "vega-lite", "svg", "sketch"] as const;
export type Language = (typeof LANGUAGES)[number];
export const isOurs = (language: string): language is Language => (LANGUAGES as readonly string[]).includes(language);

/** Any other language can be a kind of diagram that the owner has added (pages/diagram-kinds.ts). It is called so: */
export const isKindName = (name: string): boolean => /^[a-z][a-z\d-]{1,39}$/.test(name);
/** Its script, and what somebody has written for it. */
export interface OfKind {
  script: string;
  source: string;
  width: number;
}
/** What the script makes of that: a diagram in one of our languages. */
export interface Written {
  language: Language;
  source: string;
}

/** A diagram that is to be drawn. */
export interface Asked {
  language: Language;
  /** How it is written. */
  source: string;
  /** The room that there is for it, in pixels: some diagrams can be drawn narrower. */
  width: number;
  /** The fonts of the text around it. */
  font: string;
  /** Where the files of the text are, of which one may have the data of a chart. Only a page has files. */
  files?: string | undefined;
  /** How large the pictures are that it shows, by their names in it. They themselves come into it when it is drawn. */
  pictures?: Record<string, Size>;
}

/** In pixels */
export interface Size {
  width: number;
  height: number;
}

/** Where a file of the page is that a text names. Nothing for what is elsewhere, and where the text has no files. */
export const fileNamed = (name: string, files: string | undefined): string | undefined =>
  files === undefined || /^(?:[a-z][a-z\d+.-]*:|[/\\#?])/i.test(name) ? undefined : files + name;

/** The picture of it by day and by night (SVG), which has the same size in both. */
export interface Drawing extends Size {
  day: string;
  night: string;
  /** Any narrower, some of the words in it would be too small to read. */
  least: number;
  /** What it is called or, without a name, the words in it: for whoever hears it. */
  name: string;
}

/**
 * Why there is none: what is wrong with how it is written, and in which line. 0 is no line. Nothing is wrong with what
 * only shows a piece of code: its fault has no words.
 */
export interface Fault {
  fault: string;
  line: number;
}

/** Undefined when nothing can be drawn now, whatever is written: the library has not loaded. */
export type Drawn = Drawing | Fault | undefined;

/** What draws, all of it in the sandbox of the pages, and what the site has for the kinds with these names. */
export interface Drawers {
  draw(asked: Asked): Promise<Drawn>;
  write(asked: OfKind): Promise<Written | Fault | undefined>;
  scriptsOf(names: string[]): Promise<Record<string, string>>;
}
