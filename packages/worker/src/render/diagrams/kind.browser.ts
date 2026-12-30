/**
 * Has the script of a kind of diagram that the owner has added (pages/diagram-kinds.ts) write one in a language of ours.
 * It runs in a thread of its own, and only once: there it finds nothing of the page for which it draws, and one that comes
 * to no end is stopped.
 */
import { type Fault, LANGUAGES, type OfKind, type Written } from "../../ui/diagrams.ts";
import thread from "./kind-thread.browser.ts?script";
import { short } from "./picture.browser.ts";

/** So long one may take with all that it loads, in seconds. */
const PATIENCE = 10;

export interface Answer {
  said?: unknown;
  fault?: unknown;
  line?: unknown;
}

export async function write(asked: OfKind): Promise<Written | Fault> {
  const { said, fault, line } = await answerTo(asked);
  if (fault) return { fault: short(String(fault)), line: Number(line) || 0 };
  const given = new Map(Object.entries(Object(said)));
  const language = LANGUAGES.find((one) => given.get(one));
  if (!language) return { fault: 'Its script gives nothing to draw, such as { sketch: "…" }.', line: 0 };
  const source = given.get(language);
  return { language, source: typeof source === "string" ? source : JSON.stringify(source) };
}

async function answerTo(asked: OfKind): Promise<Answer> {
  const address = URL.createObjectURL(new Blob([thread], { type: "text/javascript" }));
  const worker = new Worker(address);
  const answer = await new Promise<Answer>((done) => {
    worker.onmessage = ({ data }) => done(Object(data));
    worker.postMessage(asked);
    setTimeout(done, PATIENCE * 1000, { fault: `Its script has come to no end within ${PATIENCE} seconds.` });
  });
  worker.terminate();
  URL.revokeObjectURL(address);
  return answer;
}
