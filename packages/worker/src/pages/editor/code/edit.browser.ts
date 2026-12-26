/*! CodeMirror (MIT), © 2018–2021 Marijn Haverbeke and others: https://codemirror.net */
/** The screen on which somebody writes in the files of a page in HTML (pages/screens/edit-code.ts). */
import { startEditing } from "../start.browser.ts";
import { CodeSheet } from "./code.browser.ts";

startEditing('.written[data-writes="code"]', (editor) => new CodeSheet(editor));
