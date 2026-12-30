/**
 * Has the diagrams on our own screens drawn by a document in the sandbox of the pages (render/diagrams.ts says why). Its
 * frame is never seen: the text of a diagram goes there, and its pictures come back. Each language has a frame of its
 * own, which comes with the first diagram, so that none waits for what another one loads, or fails with it. One more is
 * for the scripts of all kinds that the owner has added.
 */
import { diagrams } from "../diagrams.browser.ts";
import {
  type Asked,
  DIAGRAMS,
  type Drawing,
  type Drawn,
  type Fault,
  isOurs,
  type OfKind,
  type Written,
} from "../diagrams.ts";
import { make, onceStyled } from "../dom.browser.ts";

/** So long one may take, with all that has to be loaded for the first. */
const PATIENCE = 20_000;

const frames = new Map<string, Promise<HTMLIFrameElement>>();

const load = () =>
  new Promise<HTMLIFrameElement>((done) => {
    const frame = make("iframe", { src: DIAGRAMS, onload: () => done(frame) });
    frame.setAttribute("sandbox", "allow-scripts");
    // Not `hidden`: nothing in it could be measured then.
    frame.style.cssText = "position: fixed; top: 0; left: 0; width: 0; height: 0; border: 0; visibility: hidden";
    document.body.append(frame);
  });

/** What the frame with this name answers, as far as `read` finds something in it. */
async function ask<Answer>(
  name: string,
  asked: Asked | OfKind,
  read: (said: Said) => Answer | undefined,
): Promise<Answer | Fault | undefined> {
  const frame = frames.get(name) ?? load();
  frames.set(name, frame);
  const answer = await new Promise<Answer | Fault | undefined>((done) => {
    const { port1: here, port2: there } = new MessageChannel();
    here.onmessage = ({ data }) => done(read(Object(data)) ?? faultIn(Object(data)));
    setTimeout(done, PATIENCE);
    void frame.then(({ contentWindow }) => contentWindow!.postMessage(asked, "*", [there]));
  });
  if (!answer && frame === frames.get(name)) {
    // Something has not come, or has gone wrong there: the next one has a new frame.
    frames.delete(name);
    void frame.then((old) => old.remove());
  }
  return answer;
}

// What comes back is no more to be trusted than a page: the texts are anybody's, and the library reads them all.

type Said = Partial<Record<string, unknown>>;
const isText = (one: unknown): one is string => typeof one === "string";
const isSize = (one: unknown) => typeof one === "number" && one > 0 && one < 100_000;

const faultIn = ({ fault, line }: Said): Fault | undefined =>
  isText(fault) ? { fault, line: Number(line) || 0 } : undefined;

function drawnIn(said: Said): Drawing | undefined {
  const { day, night, name, width, height, least } = said;
  const isDrawn = [day, night, name].every(isText) && [width, height, least].every(isSize);
  return isDrawn ? (said as unknown as Drawing) : undefined;
}

const writtenIn = ({ language, source }: Said): Written | undefined =>
  isText(language) && isOurs(language) && isText(source) ? { language, source } : undefined;

async function scriptsOf(names: string[]): Promise<Record<string, string>> {
  const answer = await fetch(`/diagrams?kinds=${names.join()}`);
  if (!answer.ok) throw new Error(`/diagrams: ${answer.status}`);
  return answer.json();
}

const show = diagrams({
  draw: (asked): Promise<Drawn> => ask(asked.language, asked, drawnIn),
  write: (asked) => ask("kinds", asked, writtenIn),
  scriptsOf,
});
// Those that are known stand there before the new screen goes to its place.
document.addEventListener("turned", show);
// And some come without a new screen, as in the preview of a comment.
new MutationObserver(show).observe(document.body, { childList: true, subtree: true });
onceStyled(show);
