import { asset } from "../../ui/assets.ts";
import paperInPaper from "../papers/paper-in-paper.browser.ts?script";
import pageScript from "../script/page.browser.ts?script";
import publicScript from "../script/public.browser.ts?script";

/** Opens the page in its frame, and papers beside it. */
export const PAGE_SCRIPT = asset("page.js", pageScript);
/** Opens the page in its frame, for whoever has its public link. */
export const PUBLIC_SCRIPT = asset("public.js", publicScript);
/** The layout of paper-in-paper for the papers, which is loaded for those who have picked it (../papers/choice.browser.ts). */
export const PIP_SCRIPT = asset("paper-pip.js", paperInPaper);
