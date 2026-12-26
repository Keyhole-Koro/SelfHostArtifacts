/*! ProseMirror (MIT), © 2015–2017 Marijn Haverbeke and others: https://prosemirror.net
 *  marked (MIT), © 2018+ MarkedJS, 2011–2018 Christopher Jeffrey: https://marked.js.org */
/** The screen on which somebody writes in the text of a page (pages/screens/edit-text.ts). */
import { startEditing } from "../start.browser.ts";
import { TextSheet } from "./text.browser.ts";

startEditing('.written[data-writes="text"]', (editor) => new TextSheet(editor));
