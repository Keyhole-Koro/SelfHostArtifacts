/** The screen of somebody who has a page's public link: the page is opened in its frame, and kept open. */
import { find } from "../../ui/dom.browser.ts";
import { keepPlace } from "./place.browser.ts";
import { Stage, takeKeys } from "./stage.browser.ts";

const stage = new Stage(find(".stage"));
keepPlace(stage);
takeKeys(stage);
const { src, version } = stage.about;
stage.show(src, version);
