import { inLanguages } from "../lang.ts";

/** What the script of the frame says by itself, when the site does not answer as it should. */
export const SCRIPT_WORDS = inLanguages({
  en: {
    unreachable: "The site cannot be reached. Is the network there?",
    notSent: "Not sent. Is the network there?",
  },
  ja: {
    unreachable: "サイトにつながりません。通信を確かめてください。",
    notSent: "送信できませんでした。通信を確かめてください。",
  },
});
