import { inLanguages } from "../ui/lang.ts";
import type { Refused } from "../ui/refused.ts";
import { SECRET_SCRIPT_WORDS } from "./secret-words.ts";

/** What the recipient reads first, who is often somebody outside. The rest is said by the script (secret-words.ts). */
export const SECRET_WORDS = inLanguages({
  en: {
    noscript: "Turn on JavaScript to receive the secret.",
    shared: "There is a secret here for you. Once you press Show, only this browser can show it.",
    open: "Show",
    asked:
      "The secret appears here as soon as it is sent. You can also close this page, and open the link again later in this browser.",
    digits: "If the sender asks you for digits, read them these.",
    loading: "Loading…",
    until: ["The link works until ", "."],
    kept: "The site cannot read the secret. It has only an encrypted copy, and deletes that when you are done.",
  },
  ja: {
    noscript: "受け取るには、JavaScript を有効にしてください。",
    shared: "あなた宛ての秘密が入っています。「表示する」を押すと、そのあとはこのブラウザでしか見られません。",
    open: "表示する",
    asked: "秘密は、届くとここに表示されます。閉じてしまっても、あとでこのブラウザで同じリンクを開けば、受け取れます。",
    digits: "送る人に数字を聞かれたら、これを読み上げてください。",
    loading: "読み込んでいます…",
    until: ["このリンクは、", "まで使えます。"],
    kept: "サイトの側では、秘密を読めません。置いてあるのは暗号化したものだけで、受け取りが終わると消えます。",
  },
});

/** The same when the link is opened too late as when it ends while the page is open. */
export const SECRET_REFUSED = inLanguages<Refused>({
  en: { secret_gone: SECRET_SCRIPT_WORDS.en.gone },
  ja: { secret_gone: SECRET_SCRIPT_WORDS.ja.gone },
});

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
