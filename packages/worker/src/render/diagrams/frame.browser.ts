/** Draws for the screen around it (ui/frame/diagrams.browser.ts): each message is a diagram, and brings the way back. */
import type { Asked, OfKind } from "../../ui/diagrams.ts";
import { draw } from "./draw.browser.ts";
import { write } from "./kind.browser.ts";

addEventListener("message", ({ source, data, ports: [back] }: MessageEvent<Asked | OfKind>) => {
  if (source !== parent) return;
  const answer = "script" in data ? write(data) : draw(data);
  void answer.then((said) => back?.postMessage(said));
});
