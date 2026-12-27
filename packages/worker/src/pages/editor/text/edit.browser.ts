/** The screen on which somebody writes in the text of a page (pages/screens/edit-text.ts). */
import { startEditing } from "../start.browser.ts";
import { TextSheet } from "./text.browser.ts";

startEditing('.written[data-writes="text"]', (editor) => new TextSheet(editor));
