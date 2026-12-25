/*! @keyhole-koro/paper-in-paper 0.5.0 | MIT License | Copyright (c) 2026 Keyhole-Koro */
/** The second layout as a script of its own (/assets/paper-pip.js), which choice.browser.ts loads when it is picked. */
import { createEngine } from "./paper-in-paper.ts";

globalThis.PaperPip = { createEngine };
