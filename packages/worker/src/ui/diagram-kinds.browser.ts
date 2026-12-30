/**
 * The kinds of diagram that the owner has added (pages/diagram-kinds.ts). Code in any language but our own can be one:
 * then the site has a script for it, which writes a diagram in a language of ours.
 */
import { withPictures } from "./diagram-pictures.browser.ts";
import { type Asked, type Drawers, type Drawn, isKindName, isOurs, type Language } from "./diagrams.ts";

/** So long a script counts, in milliseconds: meanwhile an agent can have added or changed one. */
const FRESH = 60_000;

/** Gives what finds the script of a kind, as far as is known. The site is asked for it, and `learnt` called after that. */
export function scriptsFrom({ scriptsOf }: Drawers, learnt: () => void): (kind: string) => string | undefined {
  const known = new Map<string, { script?: string | undefined; since: number }>();
  let wanted: string[] = [];
  async function ask(): Promise<void> {
    const names = wanted;
    wanted = [];
    const answer = await scriptsOf(names).then(Object.entries, () => undefined);
    if (!answer) return;
    const given = new Map<string, string>(answer);
    for (const name of names) known.set(name, { script: given.get(name), since: known.get(name)!.since });
    learnt();
  }
  return (name) => {
    if (isOurs(name) || !isKindName(name)) return undefined;
    const kind = known.get(name);
    if (!kind || kind.since + FRESH < Date.now()) {
      known.set(name, { ...kind, since: Date.now() });
      if (wanted.push(name) === 1) queueMicrotask(ask);
    }
    return kind?.script;
  };
}

/** What somebody has written: in a language of ours, or in that of a kind, which has a script. */
export interface Block extends Omit<Asked, "language" | "pictures"> {
  language: string;
  script?: string | undefined;
}

/** Draws it, after its script has written it in a language of ours. */
export async function drawnBy({ draw, write }: Drawers, { language, script, ...text }: Block): Promise<Drawn> {
  if (!script) return withPictures({ ...text, language: language as Language }, draw);
  const written = await write({ script, source: text.source, width: text.width });
  if (!written || "fault" in written) return written;
  const drawn = await withPictures({ ...text, ...written }, draw);
  if (!drawn || "day" in drawn) return drawn;
  // Nothing is wrong with the text that stands there, but with what the script has made of it.
  const [line, fault] = [drawn.line ? `, line ${drawn.line}` : "", drawn.fault || "There is no <svg> in it."];
  return { fault: `In the ${written.language} that its script gives${line}: ${fault}`, line: 0 };
}
