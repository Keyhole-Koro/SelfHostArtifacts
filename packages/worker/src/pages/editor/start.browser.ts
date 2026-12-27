/**
 * Puts an editor where the server has drawn the place for it, and takes it away with the screen. The frame's script
 * (ui/frame.browser.ts) goes from screen to screen, and says when it has "turned".
 */
import { Editor, type Sheet } from "./editor.browser.ts";
import { stayAboveKeyboard } from "./keyboard.browser.ts";

/** `place` names the element for this kind of editor, and `open` opens what one writes in there. */
export function startEditing(place: string, open: (editor: Editor) => Sheet): void {
  let editor: Editor | undefined;
  function look(): void {
    const box = document.querySelector<HTMLElement>(place);
    if (editor && editor.box !== box) {
      editor.end();
      editor = undefined;
    }
    // A screen that has come back waits for what the server says of it now.
    if (!box || editor || "kept" in box.dataset) return;
    editor = new Editor(box, open);
    stayAboveKeyboard(editor.over);
    // Elsewhere that would bring up the keyboard, before one has read what is there.
    if (matchMedia("(pointer: fine)").matches) editor.focus();
  }
  look();
  document.addEventListener("turned", look);
}
