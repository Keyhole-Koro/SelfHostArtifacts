/**
 * Diagrams in Markdown: a block of code in Mermaid is shown as the diagram that it describes. ui/diagrams.browser.ts puts
 * the pictures into their places, and diagrams/draw.browser.ts draws them, with a library that is loaded for that.
 *
 * A page that is written in Markdown draws its own. Our own screens load nothing from elsewhere, and no such library may
 * run where somebody is signed in. For them this document draws, in a frame that nobody sees: it has the sandbox and the
 * policy of the pages, and only pictures come back from it.
 */
import { html, raw } from "../ui/html.ts";
import frame from "./diagrams/frame.browser.ts?script";
import { frameDocument } from "./document.ts";

/** The same for everybody. It has no words of its own. */
export const diagramsHtml = (): string =>
  frameDocument({ lang: "en", head: "", body: html`<script>${raw(frame)}</script>` });
