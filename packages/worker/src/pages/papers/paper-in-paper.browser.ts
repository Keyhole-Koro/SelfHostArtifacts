/** The second layout as a script of its own (/assets/paper-pip.js), which choice.browser.ts loads when it is picked. */
import { createEngine } from "./paper-in-paper.ts";

globalThis.PaperPip = { createEngine };
