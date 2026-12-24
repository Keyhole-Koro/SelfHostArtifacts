import { type Html, html, type Piece } from "../ui/html.ts";
import { form, toast } from "../ui/parts.ts";
import { addressWith } from "../ui/screen.ts";
import { FRAME_WORDS } from "../ui/words.ts";
import type { Around } from "./around.ts";
import { frontAddress } from "./scene.ts";
import { FRONT_WORDS } from "./words.ts";

/** What can be done on the screen of a project. Its forms lead back to the screen with one of these in the address. */
export type Done =
  "changed" | "kept" | "took" | "refused" | "wished" | "unwished" | "returned" | "arranged" | "answered" | "undone";

/** What undoes it, as the last word of the address of a form (forms.ts), for the change whose number stands behind it. */
const UNDO: Partial<Record<string, string>> = {
  changed: "undo",
  took: "undo",
  returned: "undo",
  arranged: "return",
  refused: "reopen",
};

/** The line that says what was just done, with the way to undo it. */
export function doneLine({ screen, spot, project, mayChange }: Around): Html | null {
  const { what = "", about = "" } = spot.did ?? {};
  const t = FRONT_WORDS[screen.lang];
  if (what === "answered" && /^[A-Z][A-Z0-9]*-\d+$/.test(about))
    return toast(
      t.answered(about),
      html`<a href="${addressWith(screen.url, { open: about, panel: null })}">${t.open}</a>`,
    );
  if (!Object.hasOwn(t.did, what)) return null;
  const undo: Piece =
    mayChange &&
    UNDO[what] &&
    /^\d+$/.test(about) &&
    form(
      screen,
      `${frontAddress(project.name)}/changes/${about}/${UNDO[what]}`,
      { back: addressWith(screen.url, {}) },
      html`<button>${FRAME_WORDS[screen.lang].undo}</button>`,
    );
  return toast(t.did[what as keyof typeof t.did], undo);
}
