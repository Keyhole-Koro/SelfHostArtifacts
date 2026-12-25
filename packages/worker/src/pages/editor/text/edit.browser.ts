/*! ProseMirror (MIT), © 2015–2017 Marijn Haverbeke and others: https://prosemirror.net
 *  marked (MIT), © 2018+ MarkedJS, 2011–2018 Christopher Jeffrey: https://marked.js.org */
/**
 * The screen on which somebody writes in a page (pages/screens/edit.ts): puts the editor there, and takes it away with the
 * screen. The frame's script (ui/frame.browser.ts) goes from screen to screen, and says when it has "turned".
 */
import { Editor } from "../editor.browser.ts";
import { stayAboveKeyboard } from "../keyboard.browser.ts";
import { TextSheet } from "./text.browser.ts";

let editor: Editor | undefined;
function look(): void {
  const box = document.querySelector<HTMLElement>(".editor > .written");
  if (editor && editor.box !== box) {
    editor.end();
    editor = undefined;
  }
  // A screen that has come back waits for what the server says of it now.
  if (!box || editor || "kept" in box.dataset) return;
  editor = new Editor(box, (now) => new TextSheet(now));
  stayAboveKeyboard(editor.over);
  // Elsewhere that would bring up the keyboard, before one has read what is there.
  if (matchMedia("(pointer: fine)").matches) editor.focus();
}
look();
document.addEventListener("turned", look);
