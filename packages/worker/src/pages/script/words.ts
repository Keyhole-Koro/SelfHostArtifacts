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
    /** Above a thread that somebody has settled since the reader saw it open, or began to answer in it. */
    settledMeanwhile: "Settled meanwhile",
    /** The card of a thread has gone, for somebody has settled the thread: it is shown among the comments. */
    threadSettled: "This thread was settled meanwhile",

    // What is filled in on the page
    saving: "Saving…",
    saved: "Saved",
    savedWithOthers: "Saved, together with what others have changed",
    unreachable: "Not saved yet: the site could not be reached. It tries again when you type.",
    tryAgain: "Try again",
    /** Somebody has changed the same lines. */
    clash: (n: number, by: string) =>
      `Not saved: ${by || "someone"} changed the same lines in version ${n}. Copy what you filled in, reload the page and fill it in again.`,
    /**
     * Somebody has filled in the same field, or `more` fields besides: the reader says which one stays. A field without
     * words around it has no `label`.
     */
    sameField: (by: string, label: string, theirs: string, more: number) =>
      more
        ? `Not saved yet: ${by || "someone"} filled in ${label ? `“${label}” and ${more} other ${more > 1 ? "fields" : "field"}` : `the same ${more + 1} fields`} at the same time as you. They are marked in the page. Which ones stay?`
        : theirs
          ? `Not saved yet: ${by || "someone"} filled in ${label ? `“${label}”` : "the same field"} at the same time, with “${theirs}”. Which one stays?`
          : `Not saved yet: ${by || "someone"} emptied ${label ? `“${label}”` : "the same field"} at the same time. Which one stays?`,
    /** The reader has left the page without an answer to that. */
    leftAsked: (title: string, label: string, more: number) =>
      `What you wrote ${label ? `for “${label}”${more ? ` and ${more} other ${more > 1 ? "fields" : "field"}` : ""}` : more ? `in ${more + 1} fields` : "in a field"} on “${title}” is not saved: someone else filled in the same at the same time.`,
    keepMine: "Keep mine",
    takeTheirs: (by: string) => (by ? `Take ${by}’s` : "Take theirs"),
    /** The reader has taken what the other one wrote, and has nothing else to save. */
    tookTheirs: (by: string) => `It stays as ${by || "someone else"} filled it in.`,
    /** Somebody has changed what there is to fill in. */
    otherFields:
      "Someone else changed this page while you filled it in. What you filled in is saved: reload the page to go on.",
    openedAgain: "The page was opened again here. Reload to go on filling it in.",
    signedOut: "Not saved: you are signed out. Copy what you filled in, then reload the page and sign in.",
    /** The device keeps it, as it keeps a comment or what is written in an editor. */
    signedOutKept:
      "Not saved: you are signed out. What you filled in is kept on this device, and is saved once you have signed in.",
    signIn: "Sign in",
    /** The same to whoever has left the page meanwhile. */
    keptFor: (title: string) =>
      `What you filled in on “${title}” is not saved: you are signed out. It is kept on this device, and is saved when you open the page after signing in.`,
    reload: "Reload",
    /** The reader has left the page meanwhile. */
    left: (title: string) =>
      `What you filled in on “${title}” is not saved yet. It is sent when the site can be reached.`,
    lost: (title: string) => `What you filled in on “${title}” could not be saved.`,
    copy: "Copy the text",

    // A page whose own script kept the screen busy
    heldBack:
      "This page kept the screen busy the last two times it was opened here, so it is not run now. You can move it to the trash under Details, or go back to an older version under Versions.",
    runAnyway: "Run it anyway",
    copied: "Copied",
  },
  ja: {
    newer: (n, by) => (by ? `${by}が第${n}版を保存しました` : `第${n}版があります`),
    show: "開く",
    loading: "読み込んでいます…",
    onThis: "ここにコメント",
    comments: (n) => `コメント${n}件`,
    goOn: "続きを書く",
    settledMeanwhile: "この間に済みになりました",
    threadSettled: "このやりとりは、この間に済みになりました",

    saving: "保存中…",
    saved: "保存しました",
    savedWithOthers: "ほかの人の変更と合わせて保存しました",
    unreachable: "まだ保存できていません。サイトにつながりませんでした。書き足すと、もう一度送ります。",
    tryAgain: "もう一度",
    clash: (n, by) =>
      `保存できませんでした。${by || "だれか"}が第${n}版で同じ行を変えています。書いたものを写しておき、開き直してから書き込んでください。`,
    sameField: (by, label, theirs, more) =>
      more
        ? `まだ保存していません。${by || "ほかの人"}も同じ時に、${label ? `「${label}」とほか${more}か所` : `同じ${more + 1}か所`}に書き込みました。ページの中の印の付いた所です。どちらを残しますか。`
        : theirs
          ? `まだ保存していません。${by || "ほかの人"}も同じ時に、${label ? `「${label}」` : "同じ項目"}に「${theirs}」と書き込みました。どちらを残しますか。`
          : `まだ保存していません。${by || "ほかの人"}が同じ時に、${label ? `「${label}」` : "同じ項目"}を空にしました。どちらを残しますか。`,
    leftAsked: (title, label, more) =>
      `「${title}」の${label ? `「${label}」${more ? `とほか${more}か所` : ""}` : more ? `${more + 1}か所` : "項目"}に書いたものは、保存していません。ほかの人も同じ時に書き込んでいます。`,
    keepMine: "自分のを残す",
    // 「どちらを残しますか。」に、どちらの答えも「残す」で答える。名前が分からないときは、問いと同じ「ほかの人」。
    takeTheirs: (by) => `${by || "ほかの人"}のを残す`,
    tookTheirs: (by) => `${by || "ほかの人"}が書き込んだものを残しました。`,
    otherFields: "書き込んでいる間に、ほかの人が項目を変えました。書いた分は保存してあります。開き直すと続けられます。",
    openedAgain: "ここでページが開き直されました。続きを書き込むには、もう一度開いてください。",
    signedOut: "ログインが切れていて、保存できませんでした。書いたものを写しておき、開き直してログインしてください。",
    signedOutKept:
      "ログインが切れていて、保存できていません。書き込んだものはこの端末に残してあり、ログインすると保存します。",
    signIn: "ログイン",
    keptFor: (title) =>
      `「${title}」に書き込んだものは、ログインが切れていて保存できていません。この端末に残してあり、ログインしてページを開くと保存します。`,
    reload: "開き直す",
    left: (title) => `「${title}」に書き込んだものは、まだ保存できていません。サイトにつながったら送ります。`,
    lost: (title) => `「${title}」に書き込んだものを、保存できませんでした。`,
    copy: "文章をコピー",
    heldBack:
      "ここで開いたとき、2 回続けてこのページが画面を止めたので、今は動かしていません。「情報」からゴミ箱に入れたり、「版」から前の版に戻したりできます。",
    runAnyway: "それでも動かす",
    copied: "コピーしました",
  },
});
