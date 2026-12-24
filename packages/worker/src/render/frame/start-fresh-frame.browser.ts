/**
 * Starts a frame whose text is saved from the screen around it. When the reader comes back to this screen, too, the
 * browser may open in it what it showed last: an older version, whose text would be saved over the newer one, or a page
 * of somebody else. Chrome and Safari look that up by the frame's name, which is a new one each time (freshName).
 * Firefox has to be told again.
 */
import { startFrame } from "./start.browser.ts";

startFrame((way) => way !== "navigate");
