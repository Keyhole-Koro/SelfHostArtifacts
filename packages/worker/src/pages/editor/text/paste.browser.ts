/** What is pasted into a text or dropped on it, and what is copied of it: as Markdown, or as what another program shows. */
import type { Slice } from "prosemirror-model";
import { Plugin, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { picturesIn } from "../../../ui/pictures.browser.ts";
import type { AsWritten } from "./as-written.ts";
import { asItGoesIn, copied, pasted, pastedAsItIs } from "./clipboard.ts";
import { setLink } from "./commands.ts";
import { asAddress } from "./links.ts";

interface Taking {
  asWritten: AsWritten;
  /** Takes files where the caret is. */
  takePictures(files: File[]): void;
}

/** These say how letters look in a window, and nothing of what the text is: an editor of code has only such ones. */
const PLAIN = "html, head, body, meta, style, title, div, span, br, font";
const isPlain = (html: string): boolean =>
  !new DOMParser().parseFromString(html, "text/html").querySelector(`:not(${PLAIN})`);

/** Before the plugin for tables, which has an own way with what is pasted into one. */
export const pasting = ({ asWritten, takePictures }: Taking): Plugin =>
  new Plugin({
    props: {
      // With Shift it stays as it is, letter by letter.
      clipboardTextParser: (text, $at, isAsItIs) => (isAsItIs ? pastedAsItIs(text) : pasted(text, $at)),
      clipboardTextSerializer: (slice) => copied(slice, asWritten),
      handlePaste(view, { clipboardData }) {
        // It comes from us, below.
        if (!clipboardData) return false;
        const pictures = picturesIn(clipboardData);
        if (pictures.length) return takeAll(takePictures, pictures);
        const text = clipboardData.getData("text/plain");
        const { selection } = view.state;
        const address = selection instanceof TextSelection && !selection.empty && asAddress(text);
        if (address) return setLink(address, address)(view.state, view.dispatch);
        const html = clipboardData.getData("text/html");
        return !!text && !!html && isPlain(html) && view.pasteText(text);
      },
      handleDrop(view, event, _, isMoved) {
        const pictures = isMoved ? [] : picturesIn(event.dataTransfer);
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (!pictures.length || !at) return false;
        const { tr } = view.state;
        view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(at.pos))));
        return takeAll(takePictures, pictures);
      },
    },
  });

function takeAll(takePictures: Taking["takePictures"], pictures: File[]): true {
  takePictures(pictures);
  return true;
}

/** After it: what another program had as a heading or a list does not melt into the line in which it is pasted. */
export const pastingBlocks = new Plugin({
  props: {
    handlePaste(view: EditorView, event: ClipboardEvent, slice: Slice) {
      const html = event.clipboardData?.getData("text/html") ?? "";
      // What was copied here goes back as it was.
      if (!html || html.includes("data-pm-slice")) return false;
      const { tr, selection } = view.state;
      view.dispatch(tr.replaceSelection(asItGoesIn(slice, selection.$from)).scrollIntoView().setMeta("paste", true));
      return true;
    },
  },
});
