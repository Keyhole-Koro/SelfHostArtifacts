import { inLanguages } from "../ui/lang.ts";

/** What the recipient reads: often somebody outside, so in Japanese too. The page's script gets them as well. */
export const WORDS = {
  en: {
    title: "Receive a secret",
    expires: "Link expires",
    loading: "Loading…",
    noscript: "Turn on JavaScript to receive the secret.",
    about:
      "The secret is encrypted for this browser only. The server keeps only the encrypted copy and deletes it when you are done.",
    preparing: "Preparing a key in this browser…",
    waiting:
      "This browser is ready. Waiting for the sender to put the secret. Keep this page open, or open this link again later in the same browser.",
    fingerprint: "Key fingerprint",
    fingerprintHint: "If the sender asks, read these digits to them.",
    otherBrowser:
      "This link was opened in another browser, and only that browser can show the secret. If that was not you, tell the person who sent it.",
    ready: "Here is the secret. Save what you need, then delete it from the server.",
    show: "Show",
    hide: "Hide",
    copy: "Copy",
    copied: "Copied",
    done: "Saved — delete it from the server",
    finished: "Deleted. You can close this page.",
    gone: "This link has expired or was already used. Ask the person who sent it for a new one.",
    storage:
      "This browser cannot keep the key (private browsing, or site data is blocked). Open the link in a normal window.",
    decryptFailed: "This browser could not decrypt the secret. Ask the sender for a new link.",
    error: "Something went wrong. Reload the page.",
    shareIntro:
      "Press Show to read it. From then on, only this browser can show it: the link does not work in any other browser.",
    open: "Show",
    linkBroken: "The link is incomplete. Open the whole link you received, including the part after #.",
  },
  ja: {
    title: "秘密の受け取り",
    expires: "リンクの期限",
    loading: "読み込んでいます…",
    noscript: "受け取るには JavaScript を有効にしてください。",
    about:
      "秘密は、このブラウザだけが読めるように暗号化されています。サーバーには暗号化したものだけが置かれ、受け取りが終わると消えます。",
    preparing: "このブラウザで鍵を用意しています…",
    waiting:
      "準備ができました。送る人が秘密を置くのを待っています。このページを開いたままにするか、あとで同じブラウザでこのリンクを開いてください。",
    fingerprint: "鍵の指紋",
    fingerprintHint: "送る人に聞かれたら、この数字を読み上げてください。",
    otherBrowser:
      "このリンクは別のブラウザで開かれていて、秘密を表示できるのはそのブラウザだけです。心当たりがなければ、送った人に知らせてください。",
    ready: "秘密が届きました。必要なものを保存してから、サーバーから消してください。",
    show: "表示",
    hide: "隠す",
    copy: "コピー",
    copied: "コピーしました",
    done: "保存した（サーバーから消す）",
    finished: "消しました。このページは閉じてかまいません。",
    gone: "このリンクは期限が切れたか、すでに使われています。送った人に新しいリンクを頼んでください。",
    storage:
      "このブラウザでは鍵を保存できません（プライベートブラウズか、サイトのデータがブロックされています）。通常のウィンドウで開いてください。",
    decryptFailed: "このブラウザでは復号できませんでした。送った人に新しいリンクを頼んでください。",
    error: "うまくいきませんでした。ページを読み込み直してください。",
    shareIntro:
      "「表示する」を押すと表示されます。そのあとは、このブラウザだけが表示できます。ほかのブラウザでこのリンクを開いても表示されません。",
    open: "表示する",
    linkBroken: "リンクが途中で切れています。届いたリンクを、# から後ろも含めてそのまま開いてください。",
  },
} as const;

export type Language = keyof typeof WORDS;

export const languageOf = (acceptLanguage: string | undefined): Language =>
  acceptLanguage?.split(",")[0]?.trim().toLowerCase().startsWith("ja") ? "ja" : "en";

/** What the owner reads about such links in the settings. */
export const SECRET_SETTINGS_WORDS = inLanguages({
  en: {
    about: [
      "Links for passing on a password or a key, made with ",
      ". Only the browser of whoever receives it can read it. A link that has ended stays here for 30 days, without the secret.",
    ],
    none: "No links yet.",
    status: {
      waiting: "Not opened yet",
      claimed: "Opened",
      sealed: "Sent",
      received: "Received",
      deleted: "Deleted",
      expired: "Expired",
    },
    made: "Made",
    opened: "Opened",
    until: "Until",
    delete: "Delete",
    deletes: "The link stops working, and the secret in it is gone.",
    did: { deleted: "Link deleted" },
  },
  ja: {
    about: [
      "パスワードや鍵を渡すためのリンクです。",
      "で作ります。中身を読めるのは、受け取る人のブラウザだけです。終わったものは、中身を消して30日間だけ残ります。",
    ],
    none: "まだありません。",
    status: {
      waiting: "まだ開かれていません",
      claimed: "開かれました",
      sealed: "送りました",
      received: "受け取られました",
      deleted: "消しました",
      expired: "期限が切れました",
    },
    made: "作成",
    opened: "開いた日",
    until: "期限",
    delete: "消す",
    deletes: "リンクは使えなくなり、中の秘密も消えます。",
    did: { deleted: "リンクを消しました" },
  },
});
