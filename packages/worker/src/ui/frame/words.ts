import { inLanguages } from "../lang.ts";

/** What the script of the frame says by itself, when the site does not answer as it should. */
export const SCRIPT_WORDS = inLanguages({
  en: {
    unreachable: "The site cannot be reached. Check your connection.",
    notSent: "No answer from the site. Check your connection.",
    unsent: "No answer from the site: this may not have arrived.",
    unsentThere: "No answer from the site: what you wrote may not have arrived.",
    again: "Try again",
    slow: "This is taking long. Still trying…",
    giveUp: "Give up",
    signedOut: "Not done: you are signed out.",
    signedOutWriting: "Not sent: you are signed out. What you wrote is kept on this device.",
    signedOutHere: "Not sent: you are signed out. Sign in in another tab, then try again.",
    signIn: "Sign in",
    show: "Show it",
  },
  ja: {
    unreachable: "サイトにつながりません。通信を確かめてください。",
    notSent: "サイトから返事がありません。通信を確かめてください。",
    unsent: "サイトから返事がなく、届いていないかもしれません。",
    unsentThere: "サイトから返事がなく、書いたものが届いていないかもしれません。",
    again: "もう一度送る",
    slow: "時間がかかっています。まだ試しています…",
    giveUp: "やめる",
    signedOut: "ログインが切れていて、変更できませんでした。",
    signedOutWriting: "ログインが切れていて、送信できませんでした。書いたものはこの端末に残っています。",
    signedOutHere: "ログインが切れていて、送信できませんでした。別のタブでログインしてから、もう一度送ってください。",
    signIn: "ログイン",
    show: "開く",
  },
});
