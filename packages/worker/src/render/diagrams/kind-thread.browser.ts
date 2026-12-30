/** The thread in which the script of a kind of diagram runs (kind.browser.ts). */
import type { OfKind } from "../../ui/diagrams.ts";
import type { Answer } from "./kind.browser.ts";

const answer = (what: Answer) => postMessage(what);

addEventListener("message", async ({ data: { script, source, width } }: MessageEvent<OfKind>) => {
  try {
    // A module, so that it can load others. Not every browser lets a thread be one itself in the sandbox.
    const module = await import(URL.createObjectURL(new Blob([script], { type: "text/javascript" })));
    if (typeof module.default !== "function") throw new Error('Its script has no "export default" with a function.');
    answer({ said: await module.default(source.replace(/\n$/, ""), { width }) });
  } catch (error) {
    // An error of any other kind is none of the text. That it has a line says nothing: Safari gives one to each.
    const { name = "Error", message = String(error), cause } = Object(error);
    answer(
      name === "Error"
        ? { fault: message, line: Object(cause).line }
        : { fault: `Its script fails. ${name}: ${message}` },
    );
  }
});
