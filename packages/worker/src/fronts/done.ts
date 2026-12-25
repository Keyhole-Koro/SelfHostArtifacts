import { ISSUE_STATES } from "@artifact/shared";
import { type Html, html } from "../ui/html.ts";
import { form, toast } from "../ui/parts.ts";
import { addressAfter, addressWith, justDone } from "../ui/screen.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import type { Around } from "./around.ts";
import { namesOf } from "./names.ts";
import { frontAddress } from "./scene.ts";
import { FRONT_WORDS } from "./words.ts";

/** What can be done on the screen of a project. Its forms lead back to the screen with one of these in the address. */
export type Done =
  | "changed"
  | "kept"
  | "took"
  | "gone"
  | "refused"
  | "wished"
  | "unwished"
  | "returned"
  | "same"
  | "arranged"
  | "answered"
  | "moved"
  | "undone"
  | "nothing";

/** What undoes it, as the last word of the address of a form (forms.ts), for the change whose number stands behind it. */
const UNDO: Partial<Record<string, string>> = {
  changed: "undo",
  took: "undo",
  returned: "undo",
  arranged: "unarrange",
  refused: "reopen",
};

/** The line that says what was just done, with the way to undo it. */
export function doneLine({ screen, project, front, mayChange }: Around): Html | null {
  const { what, about } = justDone(screen) ?? {};
  if (!what || about === undefined) return null;
  const t = FRONT_WORDS[screen.lang];
  const undo = (action: string, values: Record<string, string>): Html =>
    form(screen, action, values, html`<button>${FRAME_WORDS[screen.lang].undo}</button>`);

  // About an issue: "answered.HAR-3", or "moved.HAR-3.todo" with the state that it had.
  const [, key, was] = /^([A-Z][A-Z0-9]*-\d+)(?:\.(\w+))?$/.exec(about) ?? [];
  if (key && what === "answered")
    return toast(t.answered(key), html`<a href="${addressWith(screen.url, { open: key, panel: null })}">${t.open}</a>`);
  if (key && what === "moved")
    return toast(
      t.moved(key),
      ISSUE_STATES.some((state) => state === was) &&
        undo(`/issues/${key}`, { state: was!, back: addressAfter(screen, "undone") }),
    );

  // "undone.block:work,order:left", or "nothing.…" of the same: what was changed again since, and stays.
  if ((what === "undone" || what === "nothing") && about && front) {
    const names = namesOf(front.shape, about.split(","), screen.lang);
    return toast(what === "undone" ? t.undoneExcept(names) : t.notUndone(names));
  }

  // About the screen: "changed.12", with the number of the change.
  if (!Object.hasOwn(t.did, what)) return null;
  const change = mayChange && /^\d+$/.test(about) && UNDO[what];
  return toast(
    t.did[what as keyof typeof t.did],
    change && undo(`${frontAddress(project.name)}/changes/${about}/${change}`, { back: addressWith(screen.url, {}) }),
  );
}
