import { inLanguages } from "../ui/lang.ts";

/** What our script says to the recipient of a secret, once it knows how it stands. */
export const SECRET_SCRIPT_WORDS = inLanguages({
  en: {
    ready: "Here is the secret. Save what you need, then delete it from the site.",
    show: "Show",
    hide: "Hide",
    copy: "Copy",
    copied: "Copied",
    done: "It is saved: delete it",
    notDone: "It is not deleted yet. Check your connection and try again.",
    finished: "Deleted. You can close this page.",
    again: "Try again",
    // Why there is nothing to show
    gone: "This link has expired or was already used. Ask the person who sent it for a new one.",
    otherBrowser:
      "This link was opened in another browser, and only that one can show the secret. If that was not you, tell the person who sent it.",
    storage:
      "This browser cannot keep the key that opens the secret. Open the link in a normal window, not in a private one.",
    linkBroken: "The link is incomplete. Open the whole link that you were sent, with the part after #.",
    notOpened: "This browser could not open the secret. Ask the person who sent it for a new link.",
    error: "That did not work.",
  },
  ja: {
    ready: "秘密が届きました。必要なものを保存したら、サイトから消してください。",
    show: "表示",
    hide: "隠す",
    copy: "コピー",
    copied: "コピーしました",
    done: "保存したので、消す",
    notDone: "まだ消せていません。通信を確かめて、もう一度お試しください。",
    finished: "消しました。この画面は、閉じて構いません。",
    again: "もう一度",
    gone: "このリンクは、期限が切れたか、もう使われています。送ってくれた人に、新しいリンクを頼んでください。",
    otherBrowser:
      "このリンクは、もう別のブラウザで開かれています。秘密を見られるのは、そのブラウザだけです。心当たりがなければ、送ってくれた人に知らせてください。",
    storage:
      "このブラウザには、秘密を開くための鍵を置けません。プライベートブラウズではない普通のウィンドウで、このリンクを開いてください。",
    linkBroken: "リンクが途中で切れています。届いたリンクを、# の後ろも含めて、終わりまで開いてください。",
    notOpened: "このブラウザでは、秘密を開けませんでした。送ってくれた人に、新しいリンクを頼んでください。",
    error: "うまくいきませんでした。",
  },
});
