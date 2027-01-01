import { ISSUE_STATES, type IssueState } from "@codesk/shared";
import type { JustSaid } from "../issues/asked.ts";
import { firstLine } from "../render/markdown.ts";
import { card, message } from "../ui/forms.ts";
import { type Html, html } from "../ui/html.ts";
import { form, toast } from "../ui/parts.ts";
import { addressAfter, addressWith, justDone, type Screen } from "../ui/screen.ts";
import { FRAME_WORDS, KIND_WORDS } from "../ui/words.ts";
import type { Around } from "./around.ts";
import { namesOf } from "./names.ts";
import { frontAddress } from "./scene.ts";
import { FRONT_WORDS } from "./words.ts";

/** What can be done on the screen of a project. Its forms lead back to the screen with one of these in the address. */
export type Done =
  | "changed"
  | "made"
  | "kept"
  | "gone"
  | "refused"
  | "explained"
  | "wished"
  | "unwished"
  | "same"
  | "arranged"
  | "placed"
  | "answered"
  | "told"
  | "settled"
  | "left"
  | "moved"
  | "deleted"
  | "undone"
  | "nothing";

/** What undoes it, as the last word of the address of a form (forms.ts), for the change whose number stands behind it. */
const UNDO: Partial<Record<string, string>> = {
  changed: "undo",
  made: "undo",
  arranged: "unarrange",
  refused: "reopen",
  explained: "reopen",
};

const isState = (word: string | undefined): word is IssueState => ISSUE_STATES.some((state) => state === word);

/**
 * The line that says what was just done to a thing of a list, with the way to undo it: "answered.HAR-3.<the comment>" and
 * "told.HAR-3.<the comment>", which is what they have `said`; "settled.HAR-3"; "left.HAR-3"; "moved.HAR-3.todo.done" with the state that
 * it had and the one that it has now; "deleted.HAR-3.<its id>"; and for a page "trashed.<its id>".
 */
export function thingLine(screen: Screen, said: JustSaid | undefined): Html | null {
  const { what, about = "" } = justDone(screen) ?? {};
  const t = FRONT_WORDS[screen.lang];
  const [, key, was, is] = /^([A-Z][A-Z0-9]*-\d+)(?:\.([\w-]+))?(?:\.(\w+))?$/.exec(about) ?? [];
  const back = addressAfter(screen, "undone");
  if (key && (what === "answered" || what === "told") && said)
    return toast(
      what === "told" ? t.told(key) : t.answered(key, firstLine(said.body, 30)),
      undo(screen, `/issues/${key}/comments/${said.id}/delete`, { if_last: "1", back }),
    );
  if (key && what === "settled") return toast(t.settled(key));
  if (key && what === "left") return toast(t.left(key));
  if (key && what === "moved" && isState(was) && isState(is))
    return toast(
      t.moved(key, KIND_WORDS[screen.lang].states[is]),
      was !== is && undo(screen, `/issues/${key}`, { state: was, back }),
    );
  if (key && was && what === "deleted")
    return toast(t.deleted(key), undo(screen, `/settings/trash/issues/${was}/restore`, { back }));
  if (what === "trashed" && /^[0-9a-z]{16}$/.test(about))
    return toast(t.trashed, undo(screen, `/settings/trash/pages/${about}/restore`, { back }));
  return what === "undone" && !about ? toast(t.did.undone) : null;
}

const undo = (screen: Screen, action: string, values: Record<string, string>): Html =>
  form(screen, action, values, html`<button>${FRAME_WORDS[screen.lang].undo}</button>`);

/** The line that says what was just done on the screen of a project. */
export function doneLine({ screen, project, front, mayChange, said }: Around): Html | null {
  const { what, about } = justDone(screen) ?? {};
  if (!what || about === undefined) return null;
  const ofThing = thingLine(screen, said);
  if (ofThing) return ofThing;

  const t = FRONT_WORDS[screen.lang];
  // "undone.block:work,order:left", or "nothing.…" of the same: what was changed again since, and stays.
  if ((what === "undone" || what === "nothing") && about && front) {
    const names = namesOf(front.shape, about.split(","), screen.lang);
    return toast(what === "undone" ? t.undoneExcept(names) : t.notUndone(names));
  }

  // About the screen: "changed.12", with the number of the change. What they have "made" of it themselves is said as the
  // history says it, unless somebody has changed the screen since.
  const says = what === "made" ? "changed" : what;
  if (!Object.hasOwn(t.did, says)) return null;
  const n = mayChange && /^\d+$/.test(about) ? Number(about) : undefined;
  const own = what === "made" && front && front.n === n && front.what;
  const line = own || t.did[says as keyof typeof t.did];
  if (n === undefined || !UNDO[what]) return toast(line);
  const [change, back] = [`${frontAddress(project.name)}/changes/${n}`, addressWith(screen.url, {})];
  const why = {
    name: "answer",
    max: 300,
    says: t.change.whyNot,
    send: t.change.send,
    draft: `no:${project.name}.${n}`,
  };
  return toast(line, [
    what === "refused" && card({ does: t.change.sayWhy }, form(screen, `${change}/explain`, { back }, message(why))),
    undo(screen, `${change}/${UNDO[what]}`, { back }),
  ]);
}
