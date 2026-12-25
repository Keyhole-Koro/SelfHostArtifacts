import { asset } from "../../ui/assets.ts";
import paperInPaper from "../papers/paper-in-paper.browser.ts?script";
import pageScript from "../script/page.browser.ts?script";

/** Opens the page in its frame, and papers beside it. */
export const PAGE_SCRIPT = asset("page.js", pageScript);
/** The layout of paper-in-paper for the papers, which is loaded for those who have picked it (../papers/choice.browser.ts). */
export const PIP_SCRIPT = asset("paper-pip.js", paperInPaper);
