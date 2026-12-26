/**
 * A way to see something that is chosen for more than the moment, such as the issues of a project as a list or on a board:
 * the link says what the browser keeps (data-remember="name=value", ui/cookies.ts), and the server draws by that where an
 * address names no way. It is kept before the frame asks for the next screen, which is drawn with it.
 */
import { on, remember } from "../dom.browser.ts";

on("click", "a[data-remember]", (link: HTMLAnchorElement) => {
  const [cookie = "", value = ""] = link.dataset["remember"]!.split("=");
  remember(cookie, value);
});
