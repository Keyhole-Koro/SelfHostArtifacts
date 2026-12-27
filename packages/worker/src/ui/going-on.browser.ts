/**
 * A screen that leads on by itself (`goesOn` in document.ts), as /assets/going-on.js: its script says where to. It runs
 * before the rest of the screen has come, and nothing leads back to the screen.
 */
import { withPart } from "./part.browser.ts";

location.replace(withPart(document.currentScript?.dataset["to"] ?? "/"));
