import { inLanguages } from "../../ui/lang.ts";

/** What the script of a page's screen says by itself. */
export const PAGE_SCRIPT_WORDS = inLanguages({
  en: {
    newer: (n: number, by: string) => (by ? `${by} saved version ${n}` : `There is a version ${n}`),
    show: "Show it",
    /** In the place of a page that is not there yet, as the page says it of its text (render/doc/words.ts). */
    loading: "Loading…",
    /** A button on a passage that is selected in the page. */
    onThis: "Comment here",
    /** Above what is said about a passage: the server writes it so too (screens/page-talk.ts). */
    comments: (n: number) => `${n} comment${n === 1 ? "" : "s"}`,
    /** The button that leads to the editor, when there is something there that is not saved yet. */
    goOn: "Go on writing",

    // What is filled in on the page
    saving: "Saving…",
    saved: "Saved",
    savedWithOthers: "Saved, together with what others have changed",
    unreachable: "Not saved yet: the site could not be reached. It tries again when you type.",
    tryAgain: "Try again",
    /** Somebody has changed the same lines. */
    clash: (n: number, by: string) =>
      `Not saved: ${by || "someone"} changed the same lines in version ${n}. Copy what you filled in, reload the page and fill it in again.`,
    /** Somebody has changed what there is to fill in. */
    otherFields:
      "Someone else changed this page while you filled it in. What you filled in is saved: reload the page to go on.",
    openedAgain: "The page was opened again here. Reload to go on filling it in.",
    signedOut: "Not saved: you are signed out. Copy what you filled in, then reload the page and sign in.",
    reload: "Reload",
    /** The reader has left the page meanwhile. */
    left: (title: string) =>
      `What you filled in on “${title}” is not saved yet. It is sent when the site can be reached.`,
    lost: (title: string) => `What you filled in on “${title}” could not be saved.`,
    copy: "Copy the text",
    copied: "Copied",
  },
  ja: {
    newer: (n, by) => (by ? `${by}が第${n}版を保存しました` : `第${n}版があります`),
    show: "開く",
    loading: "読み込んでいます…",
    onThis: "ここにコメント",
    comments: (n) => `コメント${n}件`,
    goOn: "続きを書く",

    saving: "保存中…",
    saved: "保存しました",
    savedWithOthers: "ほかの人の変更と合わせて保存しました",
    unreachable: "まだ保存できていません。サイトにつながりませんでした。書き足すと、もう一度送ります。",
    tryAgain: "もう一度",
    clash: (n, by) =>
      `保存できませんでした。${by || "だれか"}が第${n}版で同じ行を変えています。書いたものを写しておき、開き直してから書き込んでください。`,
    otherFields: "書き込んでいる間に、ほかの人が項目を変えました。書いた分は保存してあります。開き直すと続けられます。",
    openedAgain: "ここでページが開き直されました。続きを書き込むには、もう一度開いてください。",
    signedOut: "ログインが切れていて、保存できませんでした。書いたものを写しておき、開き直してログインしてください。",
    reload: "開き直す",
    left: (title) => `「${title}」に書き込んだものは、まだ保存できていません。サイトにつながったら送ります。`,
    lost: (title) => `「${title}」に書き込んだものを、保存できませんでした。`,
    copy: "文章をコピー",
    copied: "コピーしました",
  },
});
