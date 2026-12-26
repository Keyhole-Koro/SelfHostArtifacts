import { inLanguages } from "../lang.ts";

/** What the script of the frame says by itself, when the site does not answer as it should. */
export const SCRIPT_WORDS = inLanguages({
  en: {
    unreachable: "The site cannot be reached. Check your connection.",
    notSent: "Not sent. Check your connection.",
    signedOut: "Not done: you are signed out.",
    signedOutWriting: "Not sent: you are signed out. What you wrote is kept on this device.",
    signIn: "Sign in",
    show: "Show it",
  },
  ja: {
    unreachable: "サイトにつながりません。通信を確かめてください。",
    notSent: "送信できませんでした。通信を確かめてください。",
    signedOut: "ログインが切れていて、変更できませんでした。",
    signedOutWriting: "ログインが切れていて、送信できませんでした。書いたものはこの端末に残っています。",
    signIn: "ログイン",
    show: "開く",
  },
});
