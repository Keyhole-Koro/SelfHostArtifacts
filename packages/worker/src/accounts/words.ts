import { inLanguages } from "../ui/lang.ts";
import type { Refused } from "../ui/refused.ts";
import { INVITE_DAYS } from "./invites.ts";
import { LOGIN_LINK_SECONDS } from "./login-links.ts";
import { PAIRING_MINUTES } from "./pairing.ts";

const LINK_MINUTES = LOGIN_LINK_SECONDS / 60;

// Where a sentence is in two parts, a command stands between them.

/** Coming in and going out. */
export const COMING_IN = inLanguages({
  en: {
    signIn: "Sign in",
    withPasskey: "Sign in with a passkey",
    noOwner: ["This site has no owner yet. Open the link for the owner that ", " has printed."],
    onlyLooking: "You came in by a link from a computer, with which you can only look. For this, use your passkey.",
    noPasskey: "No passkey on this device?",
    ifInvited: "If you were invited, open the link that you were sent. There you create a passkey.",
    ifKnown:
      "If you are signed in on another device, show a QR code there, under Account in the settings, and read it with this one.",

    becomeOwner: "Become the owner of this site",
    ownerMay: "The owner invites people, connects the computers of agents, and changes the settings.",
    invited: "You are invited",
    guestMay: "Choose a name and create a passkey, and you see the pages and issues that are shared here.",
    yourName: "Your name",
    nameSeen: "Others see it.",
    createPasskey: "Create a passkey",
    howUsed: "Your device asks for your fingerprint, your face or its passcode. There is no password.",

    signedIn: "Signed in",
    goOn: "Continue",
    signedOut: "Signed out",
    signInAgain: "Sign in again",
    linkEnded: "This sign-in link has expired",
    linkLasts: `A sign-in link works once, within ${LINK_MINUTES} minutes. Make a new link or QR code.`,
    inviteEnded: "This invite link has expired",
    inviteLasts: `An invite works once, within ${INVITE_DAYS} days. If you have created your passkey already, just sign in. Otherwise ask for a new link.`,
  },
  ja: {
    signIn: "ログイン",
    withPasskey: "パスキーでログイン",
    noOwner: ["このサイトには、まだオーナーがいません。", "が表示した、オーナー用のリンクを開いてください。"],
    onlyLooking:
      "パソコンからのリンクで入っているので、いまは見ることしかできません。続けるには、パスキーでログインしてください。",
    noPasskey: "この端末にパスキーがないとき",
    ifInvited: "招待された人は、届いたリンクを開いてください。そこでパスキーを作れます。",
    ifKnown:
      "別の端末でログインしている人は、その端末の設定にある「アカウント」でQRコードを表示し、この端末で読み取ってください。",

    becomeOwner: "このサイトのオーナーになる",
    ownerMay: "オーナーは、人を招待し、エージェントのいるパソコンをつなぎ、設定を変えられます。",
    invited: "招待が届いています",
    guestMay: "名前を決めてパスキーを作ると、共有されているページや課題を見られます。",
    yourName: "名前",
    nameSeen: "ほかの人にも表示されます。",
    createPasskey: "パスキーを作る",
    howUsed: "指紋、顔、端末のパスコードのどれかで確かめます。パスワードはありません。",

    signedIn: "ログインしました",
    goOn: "続ける",
    signedOut: "ログアウトしました",
    signInAgain: "もう一度ログイン",
    linkEnded: "このログイン用リンクは、もう使えません",
    linkLasts: `リンクは${LINK_MINUTES}分以内に1回だけ使えます。リンクかQRコードを、もう一度作ってください。`,
    inviteEnded: "この招待リンクは、もう使えません",
    inviteLasts: `招待リンクは${INVITE_DAYS}日以内に1回だけ使えます。パスキーを作った人は、そのままログインできます。まだの人は、新しいリンクを送ってもらってください。`,
  },
});

/** Connecting a computer (pairing.ts). */
export const CONNECTING = inLanguages({
  en: {
    asks: "Connect this computer?",
    may: "Its agents can then read and change what is on this site.",
    sameCode: "Check that the terminal shows the same code:",
    computer: "Computer",
    from: "Asked from",
    until: "Valid until",
    connect: "Connect",
    refuse: "Refuse",
    notYou: ["If you did not run ", " just now, refuse it."],
    connected: (computer: string) => `${computer} is connected`,
    goBack: "Go on in the terminal. You can close this window.",
    refused: "Refused",
    mayNothing: (computer: string) => [`${computer} can do nothing here. If that was a mistake, run `, " again."],
    ended: "This request has expired",
    lasts: [`A request lasts ${PAIRING_MINUTES} minutes. Run `, " again."],
  },
  ja: {
    asks: "このパソコンをつなぎますか？",
    may: "つなぐと、このパソコンのエージェントが、サイトの内容を読んだり書いたりできるようになります。",
    sameCode: "ターミナルに同じコードが出ているか、確かめてください。",
    computer: "パソコン",
    from: "申し込み元",
    until: "期限",
    connect: "つなぐ",
    refuse: "断る",
    notYou: ["いま", "を実行した覚えがなければ、断ってください。"],
    connected: (computer: string) => `${computer}をつなぎました`,
    goBack: "ターミナルに戻って続けてください。この画面は閉じてかまいません。",
    refused: "断りました",
    mayNothing: (computer: string) => [
      `${computer}は、ここでは何もできません。間違えたときは、もう一度`,
      "を実行してください。",
    ],
    ended: "この申し込みは、もう使えません",
    lasts: [`申し込みの期限は${PAIRING_MINUTES}分です。もう一度`, "を実行してください。"],
  },
});

/** Accounts and passkeys. */
export const ACCOUNT_REFUSED = inLanguages<Refused>({
  en: {},
  ja: {
    unknown_passkey: "このパスキーは、ここに登録されていないか、外されています。",
    bad_passkey: "パスキーを確かめられませんでした。もう一度お試しください。",
    answered: "このログインは、もう済んでいます。もう一度お試しください。",
    too_late: "時間がかかりすぎました。もう一度お試しください。",
    passkey_exists: "このパスキーは、もう登録されています。",
    last_passkey: "最後の1つは外せません。先に別のパスキーを足してください。",
    invite_used: "この招待は、ほかの人が先に使いました。",
    invite_ended: "この招待リンクは、もう使えません。新しいリンクを送ってもらってください。",
    bad_name: "名前は1〜64文字で入れてください。",
  },
});
