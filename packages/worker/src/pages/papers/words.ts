import { inLanguages } from "../../ui/lang.ts";

/** What stands on papers, and what their script says. */
export const PAPER_WORDS = inLanguages({
  en: {
    paper: "Paper",
    /** One whose title is not known. */
    page: "Page",
    open: "Go to page",
    openThat: "Go to this page",
    download: "Download",
    downloadThat: "Download this file",
    float: "Float",
    floatThat: "Float this paper over the others",
    putBack: "Put back",
    putThatBack: "Put this paper back where it was",
    close: "Close",

    opening: "Opening…",
    noSuchPage: "This page does not exist, or you cannot see it.",
    notOpened: "This page could not be opened.",
    signedOut: "You are signed out. Reload the page and sign in.",
    tryAgain: "Try again",

    /** Beside something that is carried */
    opens: "Opens here",
    moves: "Moves here",

    aboutPapers:
      "Links open here, inside the page. Drag a paper by its bar to move it, or drag a link to open it where you let go.",
    aboutPapersByFinger: "Links open here, inside the page. Drag a paper by its bar to move it.",
    understood: "Got it",
  },
  ja: {
    paper: "紙",
    page: "ページ",
    open: "このページへ",
    openThat: "このページに移る",
    download: "保存",
    downloadThat: "このファイルを保存する",
    float: "浮かせる",
    floatThat: "ほかの紙の上に浮かせる",
    putBack: "戻す",
    putThatBack: "元の場所に戻す",
    close: "閉じる",

    opening: "開いています…",
    noSuchPage: "このページはないか、見られません。",
    notOpened: "このページを開けませんでした。",
    signedOut: "ログインが切れています。開き直してログインしてください。",
    tryAgain: "もう一度",

    opens: "ここに開く",
    moves: "ここに移す",

    aboutPapers:
      "リンクはこの中に、紙として開きます。紙は上のバーで動かせます。リンクは、開きたい所まで引いても開けます。",
    aboutPapersByFinger: "リンクはこの中に、紙として開きます。紙は上のバーで動かせます。",
    understood: "わかった",
  },
});
