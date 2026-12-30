/**
 * The pictures in a diagram, such as a screenshot: files of the page, or what an issue has among its own. A picture that
 * stands in a page loads nothing by itself, so each of them comes into it as a whole. That happens here, where the reader
 * may see them. What draws the diagram hears only how large they are, and no library from elsewhere ever has them.
 */
import { type Asked, type Drawing, type Drawn, type Fault, fileNamed, type Language, type Size } from "./diagrams.ts";
import { all, make } from "./dom.browser.ts";

interface Picture extends Size {
  /** All of it: "data:image/png;base64,…" */
  address: string;
}

/** How a text names one, in the languages that can show some. */
const NAMED: { [language in Language]?: RegExp } = {
  sketch: /(?<!\\)!\[[^[\]]*\]\((?<name>[^()\s]+)\)/g,
  svg: /<(?:image|img|feimage)\s(?:[^<>]*?\s)?(?:xlink:)?(?:href|src)\s*=\s*["']?(?<name>[^"'\s<>]+)/gi,
};
const KEPT = /^(?:https?:\/\/[^/]+)?(\/issues\/files\/[0-9a-f]{64}\.[a-z]+)$/;

/** One comes into the page twice, for the day and for the night. So none has more than this. */
const MEGABYTES = 5;
/** So many are held for the next diagram that shows them. */
const MANY = 20;

/** Draws a diagram, and puts its pictures into it. */
export async function withPictures(asked: Asked, draw: (asked: Asked) => Promise<Drawn>): Promise<Drawn> {
  const pictures = await picturesOf(asked);
  if (!(pictures instanceof Map)) return pictures;
  const sizes = [...pictures].map(([name, { width, height }]) => [name, { width, height }]);
  const drawn = await draw({ ...asked, pictures: Object.fromEntries(sizes) });
  return drawn && "day" in drawn && pictures.size ? filled(drawn, pictures) : drawn;
}

/** Those that a text shows, by their names in it, or what is wrong with one. Nothing when one does not come now. */
async function picturesOf({ language, source, files }: Asked): Promise<Map<string, Picture> | Fault | undefined> {
  // What is only to be read in a sketch, as code, names none.
  const text = language === "sketch" ? source.replace(/`[^`\n]+`/g, (code) => " ".repeat(code.length)) : source;
  const named = [...text.matchAll(NAMED[language] ?? /$^/g)].flatMap(({ index, groups }) => {
    const name = groups!["name"]!;
    const address = files === undefined ? KEPT.exec(name)?.[1] : fileNamed(name, files);
    // One from elsewhere is not there: a sketch has a place for it, and SVG shows nothing.
    return address ? { name, address, line: text.slice(0, index).split("\n").length } : [];
  });
  const pictures = new Map<string, Picture>();
  const loaded = await Promise.all(named.map(({ address, name }) => held(address, name)));
  for (const [i, picture] of loaded.entries()) {
    if (!picture) return undefined;
    if (typeof picture === "string") return { fault: picture, line: named[i]!.line };
    pictures.set(named[i]!.name, picture);
  }
  return pictures;
}

const loading = new Map<string, ReturnType<typeof load>>();

function held(address: string, name: string): ReturnType<typeof load> {
  let picture = loading.get(address);
  if (!picture) {
    picture = load(address, name);
    loading.set(address, picture);
    void picture.then((come) => come || loading.delete(address)); // The next diagram may have more luck.
    if (loading.size > MANY) loading.delete(loading.keys().next().value!);
  }
  return picture;
}

/** A picture, or why it is none. Nothing when that cannot be said now. */
async function load(address: string, name: string): Promise<Picture | string | undefined> {
  const answer = await fetch(address).catch(() => undefined);
  if (!answer || answer.status >= 500) return undefined;
  if (!answer.ok) return `There is no picture ${name}.`;
  const file = await answer.blob().catch(() => undefined);
  if (!file) return undefined;
  if (file.size > MEGABYTES * 1024 * 1024) return `${name} has more than ${MEGABYTES} MB.`;
  const whole = await dataOf(file);
  const picture = make("img");
  const isPicture = await new Promise<boolean>((done) =>
    Object.assign(picture, { onload: () => done(true), onerror: () => done(false), src: whole }),
  );
  if (!isPicture) return `${name} is no picture.`;
  // One in SVG may say nowhere how large it is.
  return { address: whole, width: picture.naturalWidth || 300, height: picture.naturalHeight || 150 };
}

const dataOf = (file: Blob) =>
  new Promise<string>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.readAsDataURL(file);
  });

/** Puts them where SVG names them by their address, or a sketch by `data-picture` (render/diagrams/trace.browser.ts). */
function filled(drawing: Drawing, pictures: Map<string, Picture>): Drawing {
  const fill = (svg: string) => {
    const { documentElement } = new DOMParser().parseFromString(svg, "image/svg+xml");
    for (const image of all<Element>("image, img, feImage", documentElement))
      for (const attribute of ["href", "xlink:href", "src", "data-picture"]) {
        const picture = pictures.get(image.getAttribute(attribute) ?? "");
        if (picture) image.setAttribute(attribute === "data-picture" ? "href" : attribute, picture.address);
      }
    return new XMLSerializer().serializeToString(documentElement);
  };
  return { ...drawing, day: fill(drawing.day), night: fill(drawing.night) };
}
