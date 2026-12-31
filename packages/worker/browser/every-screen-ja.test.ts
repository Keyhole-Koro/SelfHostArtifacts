/** Every screen of the site in Japanese. */
import { describe } from "@codesk/testing";
import { everyScreen, sameHeight } from "./every-screen.ts";

everyScreen("Japanese", "ja");
describe("every screen", () => sameHeight());
