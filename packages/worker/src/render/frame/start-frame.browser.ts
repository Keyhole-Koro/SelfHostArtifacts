/**
 * Starts a frame that is only read. After a reload Firefox alone would open in it what it showed before, an older
 * version by now. Safari would forget the reader's place in the page if it were told again.
 */
import { startFrame } from "./start.browser.ts";

startFrame((way) => way === "reload" && navigator.userAgent.includes("Firefox/"));
