import { inLanguages } from "../ui/lang.ts";

/** What our script says when it does not come to a passkey. The site's own refusals are in words.ts. */
export const PASSKEY_WORDS = inLanguages({
  en: {
    unknownHere: "This browser does not support passkeys.",
    notUsed: "No passkey was used.",
    cancelled: "Cancelled. Try again when you are ready.",
    held: "This device or password manager already holds a passkey for you. Add one from another device instead.",
    offline: "The site cannot be reached. Check your connection and try again.",
    failed: "Something went wrong. Try again.",
    silent: (host: string) =>
      `This browser uses a passkey of ${host} only at that address, and it does not answer now. Try again later, or sign in with another passkey.`,
  },
  ja: {
    unknownHere: "このブラウザは、パスキーに対応していません。",
    notUsed: "パスキーは使われませんでした。",
    cancelled: "パスキーは作られませんでした。もう一度お試しください。",
    held: "この端末かパスワード管理アプリに、あなたのパスキーがもうあります。ほかの端末で足してください。",
    offline: "サイトにつながりません。通信を確かめて、もう一度お試しください。",
    failed: "うまくいきませんでした。もう一度お試しください。",
    silent: (host) =>
      `このブラウザは ${host} のパスキーをそのアドレスでしか使えず、いまはそこにつながりません。あとでもう一度試すか、ほかのパスキーを使ってください。`,
  },
});
