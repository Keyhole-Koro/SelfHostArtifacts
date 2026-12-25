import { inLanguages } from "../lang.ts";

/** What the script of the frame says by itself, when the site does not answer as it should. */
export const SCRIPT_WORDS = inLanguages({
  en: {
    unreachable: "The site cannot be reached. Is the network there?",
    notSent: "Not sent. Is the network there?",
    signedOut: "Not sent: you are signed out. What you wrote is kept on this device.",
    signIn: "Sign in",
  },
  ja: {
    unreachable: "サイトにつながりません。通信を確かめてください。",
    notSent: "送信できませんでした。通信を確かめてください。",
    signedOut: "ログインが切れていて、送信できませんでした。書いたものはこの端末に残っています。",
    signIn: "ログイン",
  },
});
