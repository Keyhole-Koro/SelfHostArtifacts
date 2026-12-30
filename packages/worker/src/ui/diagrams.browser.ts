/**
 * Puts diagrams into the places of their code: `pre[data-lang="mermaid"]` and the like, as the server writes it in the
 * texts of our own screens (render/markdown/blocks.ts), and the script of a page that is written in Markdown
 * (render/doc/draw.browser.ts). What is in no language of ours can be a kind that the owner has added: then the site has
 * a script for it. All other code stays as it is.
 *
 * A diagram is a picture. So nothing that its text asks for can happen here: no script runs, and no link leads anywhere.
 * The browser itself changes the picture when the night comes. The code stays where it was, unseen, or with a line under
 * it that says why no diagram can be drawn from it.
 */
import { type Block, drawnBy, scriptsFrom } from "./diagram-kinds.browser.ts";
import { DIAGRAM_WORDS } from "./diagram-words.ts";
import { type Drawers, type Drawn, isOurs } from "./diagrams.ts";
import { all, find, make } from "./dom.browser.ts";
import type { Lang } from "./lang.ts";

const t = DIAGRAM_WORDS[document.documentElement.lang as Lang];

const CODE = "pre[data-lang]:has(> code)";
/** That of which there is no diagram so far. */
const PLACES = `${CODE}:not([data-diagram])`;

/** So much of them is kept, in letters: whoever comes back to a screen finds them there at once. */
const MOST = 30_000_000;

/** So long a place keeps its new width before its diagram is drawn anew for that, in milliseconds. */
const CALM = 300;
/** So much wider it may be without that, in pixels: a bar for scrolling comes and goes. */
const LITTLE = 24;

/** Gives what shows all diagrams that have come into the page since the last time. The same one is drawn only once. */
export function diagrams(drawers: Drawers): () => void {
  const known = new Map<string, Drawn>();
  const awaited = new Set<string>();
  /** For which room each one was drawn, as a chart is as wide as that, also when somebody turns a phone; and by what. */
  const shown = new Map<HTMLElement, Pick<Block, "width" | "script">>();
  let calm = 0;
  const resized = new ResizeObserver(() => {
    clearTimeout(calm);
    calm = setTimeout(renew, CALM);
  });
  const scriptOf = scriptsFrom(drawers, renew);

  function show(places: HTMLElement[]): void {
    for (const place of places) {
      const language = languageOf(place);
      const script = scriptOf(language);
      if (!script && !isOurs(language)) continue;
      const block = { language, script, ...textAt(place) };
      const key = JSON.stringify(block);
      if (known.has(key)) {
        put(place, known.get(key));
        shown.set(place, block);
        resized.observe(place);
      } else if (!awaited.has(key)) void come(key, block);
    }
  }
  /** Shows what there is now, also in the places that have another room or another script since. */
  function renew(): void {
    for (const place of shown.keys()) if (!place.isConnected) shown.delete(place);
    const isOld = ([place, { width: room, script }]: [HTMLElement, Pick<Block, "width" | "script">]) => {
      const now = place.clientWidth;
      return (now > 0 && (now < room || now > room + LITTLE)) || scriptOf(languageOf(place)) !== script;
    };
    show([...all(PLACES), ...[...shown].filter(isOld).map(([place]) => place)]);
  }
  async function come(key: string, block: Block): Promise<void> {
    awaited.add(key);
    const drawn = await drawnBy(drawers, block);
    awaited.delete(key);
    known.set(key, drawn);
    renew();
    if (!drawn) known.delete(key); // The next screen may have more luck.
    forget();
  }
  /** Lets go of the oldest when there is too much. */
  function forget(): void {
    let kept = 0;
    for (const [key, drawn] of [...known].reverse()) {
      kept += key.length;
      if (drawn && "day" in drawn) kept += drawn.day.length + drawn.night.length;
      if (kept > MOST) known.delete(key);
    }
  }
  return () => {
    // Whoever looks at a kind sees it change, too.
    for (const place of shown.keys()) scriptOf(languageOf(place));
    show(all(PLACES));
  };
}

const languageOf = ({ dataset }: HTMLElement): string => dataset["lang"]!.toLowerCase();

function textAt(place: HTMLElement): Omit<Block, "language" | "script"> {
  // What is folded away has no width, but something around it has.
  let room: Element = place;
  while (!room.clientWidth && room.parentElement) room = room.parentElement;
  return {
    source: place.textContent,
    width: room.clientWidth,
    font: getComputedStyle(document.body).fontFamily,
    files: place.dataset["files"],
  };
}

function put(place: HTMLElement, drawn: Drawn): void {
  const { dataset } = place;
  if (!drawn || "fault" in drawn) {
    if (dataset["diagram"] === "drawn") return; // It has a picture, from before.
    dataset["diagram"] = "none";
    if (drawn?.fault) dataset["says"] = t.wrong(drawn.fault, drawn.line);
    return;
  }
  const { day, night, width, height, least, name } = drawn;
  const picture = make("img", { src: addressOf(day), width, height, alt: t.diagram(name) });
  picture.style.setProperty("--least", `${least}px`);
  const atNight = make("source", { srcset: addressOf(night), media: "(prefers-color-scheme: dark)" });
  const code = find("code", place);
  code.hidden = true;
  place.replaceChildren(code, make("picture", {}, atNight, picture));
  dataset["diagram"] = "drawn";
  delete dataset["says"]; // of the script before
}

const addressOf = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
