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
    notPublic: "This link is not public",
    ledInside:
      "The page that you were reading is public. This link leads on into the site, and the site is only for people who are signed in. If you need to see more, ask the person who sent you the page.",
    ifAccount: "If you have an account here, sign in.",

    withPasskeyOf: (host: string) => `Use a passkey of ${host}`,
    alsoAt: (hosts: string[]) =>
      hosts.length === 1
        ? `This site also has the address ${hosts[0]}. A passkey made there signs you in here too.`
        : `This site also has the addresses ${hosts.slice(0, -1).join(", ")} and ${hosts.at(-1)}. A passkey made at any of them signs you in here too.`,
    ifMadeAt: (host: string) =>
      `If your passkey was made at ${host} and this browser does not find it, use it there. You come back here signed in.`,
    signInAt: (host: string) => `Sign in at ${host}`,
    isFormer: (present: string) => `This is another address of the site. With your passkey you go on to ${present}.`,
    newPasskey: (present: string) => `Create a passkey for ${present}`,
    usedFormer: (host: string) =>
      `You signed in with a passkey made at ${host}. It goes on working as long as that address leads here.`,
    whyNew: (present: string, host: string) => `With one for ${present} you no longer depend on ${host}.`,
    later: "Later",

    becomeOwner: "Become the owner of this site",
    ownerMay: "The owner invites people, connects the computers of agents, and changes the settings.",
    invited: "You are invited",
    guestMay: "Choose a name and create a passkey, and you see the pages and issues that are shared here.",
    yourName: "Your name",
    nameSeen: "Others see it.",
    createPasskey: "Create a passkey",
    howUsed: "Your device asks for your fingerprint, your face or its passcode. There is no password.",

    signInAs: (name: string) => `Sign in as ${name}?`,
    ledHere: "You followed a link that signs you in, in this browser.",
    switches: (you: string, them: string) =>
      `You are signed in here as ${you}. The link is for ${them}, and what you do after it is done in that name.`,
    owner: (name: string) => `${name} (owner)`,
    guest: (name: string) => `${name} (guest)`,
    stay: "Stay as you are",
    switch: "Switch",
    signedIn: "Signed in",
    opening: "Opening…",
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
    notPublic: "このリンクの先は、公開されていません",
    ledInside:
      "読んでいたページは公開されています。このリンクの先はサイトの中で、ログインした人だけが見られます。見る必要があるときは、ページを送ってくれた人に頼んでください。",
    ifAccount: "アカウントのある人は、ここからログインできます。",

    withPasskeyOf: (host) => `${host} のパスキーを使う`,
    alsoAt: (hosts) =>
      `このサイトには ${hosts.join(" と ")} というアドレスもあります。そこで作ったパスキーでも、ここにログインできます。`,
    ifMadeAt: (host) =>
      `${host} で作ったパスキーがこのブラウザで見つからないときは、そちらで使えます。ログインすると、ここに戻ります。`,
    signInAt: (host) => `${host} でログイン`,
    isFormer: (present) => `ここは、このサイトの別のアドレスです。パスキーでログインすると、${present} に進みます。`,
    newPasskey: (present) => `${present} のパスキーを作りませんか`,
    usedFormer: (host) =>
      `いまのログインには、${host} で作ったパスキーを使いました。そのアドレスがここにつながっている間は、これからも使えます。`,
    whyNew: (present, host) => `${present} のパスキーを作っておくと、${host} がなくなっても困りません。`,
    later: "あとで",

    becomeOwner: "このサイトのオーナーになる",
    ownerMay: "オーナーは、人を招待し、エージェントのいるパソコンをつなぎ、設定を変えられます。",
    invited: "招待が届いています",
    guestMay: "名前を決めてパスキーを作ると、共有されているページや課題を見られます。",
    yourName: "名前",
    nameSeen: "ほかの人にも表示されます。",
    createPasskey: "パスキーを作る",
    howUsed: "指紋、顔、端末のパスコードのどれかで確かめます。パスワードはありません。",

    signInAs: (name: string) => `${name}としてログインしますか？`,
    ledHere: "開いたのは、このブラウザでログインするためのリンクです。",
    switches: (you: string, them: string) =>
      `このブラウザでは、${you}としてログインしています。このリンクは${them}用で、切り替えたあとにすることは、その人がしたことになります。`,
    owner: (name: string) => `${name}（オーナー）`,
    guest: (name: string) => `${name}（ゲスト）`,
    stay: "切り替えない",
    switch: "切り替える",
    signedIn: "ログインしました",
    opening: "開いています…",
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

/** One's own account, in the settings. */
export const ACCOUNT_WORDS = inLanguages({
  en: {
    name: "Name",
    nameStands: "It stands beside what you write.",
    save: "Save",
    passkeys: "Passkeys",
    passkeysAre:
      "The key with which a device or a password manager signs you in. Have one on each device that you use.",
    addPasskey: "Add a passkey",
    noPasskeys: "None yet. With one you sign in without a link from a computer.",
    added: "Added",
    lastUsed: "Last used",
    notUsed: "Not used yet",
    madeAt: (host: string) => `Made at ${host}`,
    madeElsewhere: (host: string) =>
      `Made at ${host}. That address does not lead here any more, so it cannot sign you in.`,
    remove: "Remove",
    removesPasskey: "It will not sign you in any more, and your other browsers are signed out.",
    signedIn: "Where you are signed in",
    thisBrowser: "This browser",
    signOut: "Sign out",
    others: (n: number) => (n === 1 ? "1 other browser" : `${n} other browsers`),
    signOutOthers: "Sign out there",
    onPhone: "Sign in on a phone",
    phoneReads: `The camera of the phone reads a QR code, and the phone is signed in as you. The code works once, within ${LINK_MINUTES} minutes.`,
    showCode: "Show the QR code",
    scan: "Read this with the camera of the phone",
    signsIn: (name: string) =>
      `It signs the phone in as ${name}. It works once, within ${LINK_MINUTES} minutes. Then add a passkey on the phone.`,
    codeIs: "QR code with a link that signs in once",
    linkInstead: "Show the link instead",
    codeOver: "This code does not work any more",
    codeLasts: `A code works once, within ${LINK_MINUTES} minutes, and only the browser that asked for it shows it. Show a new one to sign a phone in.`,
    newCode: "Show a new QR code",
    back: "Back to the account",
    did: {
      renamed: "Name saved",
      added: "Passkey added",
      removed: "Passkey removed",
      ended: "Signed out in the other browsers",
    },
  },
  ja: {
    name: "名前",
    nameStands: "書いたものの横に出ます。",
    save: "保存",
    passkeys: "パスキー",
    passkeysAre:
      "端末やパスワードマネージャーが持っている、ログイン用の鍵です。使う端末ごとに1つあると、どれからでも入れます。",
    addPasskey: "パスキーを追加",
    noPasskeys: "まだありません。追加すると、パソコンからのリンクなしでログインできます。",
    added: "追加",
    lastUsed: "最後に使用",
    notUsed: "まだ使っていません",
    madeAt: (host) => `${host} で作成`,
    madeElsewhere: (host) => `${host} で作成。そのアドレスがここにつながらなくなったため、ログインには使えません。`,
    remove: "外す",
    removesPasskey: "この鍵ではログインできなくなり、ほかのブラウザからもログアウトします。",
    signedIn: "ログイン中のブラウザ",
    thisBrowser: "このブラウザ",
    signOut: "ログアウト",
    others: (n: number) => `ほかのブラウザ${n}つ`,
    signOutOthers: "ログアウトさせる",
    onPhone: "スマホでログイン",
    phoneReads: `スマホのカメラでQRコードを読み取ると、あなたとしてログインします。使えるのは${LINK_MINUTES}分以内に1回だけです。`,
    showCode: "QRコードを表示",
    scan: "スマホのカメラで読み取ってください",
    signsIn: (name: string) =>
      `スマホが${name}としてログインします。使えるのは${LINK_MINUTES}分以内に1回だけです。入れたら、スマホでもパスキーを追加してください。`,
    codeIs: "1回だけ使えるログイン用リンクのQRコード",
    linkInstead: "リンクで表示",
    codeOver: "このコードは、もう使えません",
    codeLasts: `コードが使えるのは${LINK_MINUTES}分以内に1回だけで、作ったブラウザにしか表示されません。スマホでログインするには、新しいコードを表示してください。`,
    newCode: "新しいQRコードを表示",
    back: "アカウントに戻る",
    did: {
      renamed: "名前を保存しました",
      added: "パスキーを追加しました",
      removed: "パスキーを外しました",
      ended: "ほかのブラウザからログアウトしました",
    },
  },
});

/** The people of the site and the computers of its agents, in the settings. */
export const PEOPLE_WORDS = inLanguages({
  en: {
    see: "Whoever you invite can read every page, except in projects that are for their members only.",
    you: "You",
    root: "Owner",
    viewer: "Guest",
    passkeys: (n: number) => (n === 1 ? "1 passkey" : `${n} passkeys`),
    joined: "Joined",
    remove: "Remove",
    removes: (name: string) =>
      `${name} cannot open this site any more, and computers that they connected are removed too. What they wrote stays.`,
    invite: "Create an invite link",
    openAre: "Not used yet",
    until: "Until",
    cancel: "Cancel",
    cancels: "Whoever has this link cannot use it any more.",
    invited: "Invite link",
    sendIt: `Send it to one person: it works once, within ${INVITE_DAYS} days. It stays on this screen, in this browser, until it is used.`,
    notShown:
      "This link cannot be shown any more: it was used or cancelled, it has expired, or another browser made it. If you still need one, create a new link.",
    back: "Back to the people",
    did: {
      removed: (name: string) => `${name} was removed`,
      cancelled: "The link does not work any more",
    },
  },
  ja: {
    see: "招待した人は、メンバー限定のプロジェクトを除いて、すべてのページを読めます。",
    you: "あなた",
    root: "オーナー",
    viewer: "ゲスト",
    passkeys: (n: number) => `パスキー${n}個`,
    joined: "参加",
    remove: "外す",
    removes: (name: string) => `${name}はこのサイトを開けなくなり、つないだパソコンも外れます。書いたものは残ります。`,
    invite: "招待リンクを作る",
    openAre: "まだ使われていません",
    until: "期限",
    cancel: "無効にする",
    cancels: "このリンクを受け取った人も、もう使えなくなります。",
    invited: "招待リンク",
    sendIt: `招待する人に送ってください。${INVITE_DAYS}日以内に1人だけ使えます。使われるまで、このブラウザのこの画面でもう一度見られます。`,
    notShown:
      "このリンクは、もう表示できません。使われたか、無効にされたか、期限が切れたか、別のブラウザで作ったものです。まだ必要なら、新しいリンクを作ってください。",
    back: "人の一覧に戻る",
    did: {
      removed: (name: string) => `${name}を外しました`,
      cancelled: "招待リンクを無効にしました",
    },
  },
});

export const COMPUTER_WORDS = inLanguages({
  en: {
    may: ["Their agents read and write pages and issues here. To add a computer, run ", " on it."],
    none: "None yet.",
    connected: "Connected",
    lastUsed: "Last used",
    notUsed: "Not used yet",
    remove: "Remove",
    removes: (name: string) => [
      `${name} can do nothing here any more, and browsers that the command has opened are signed out. To connect it again, run `,
      " on it.",
    ],
    knows: (sources: string) => `It knows the secret of ${sources}: connect GitHub again afterwards.`,
    /** Of which projects it takes up issues by itself. */
    takes: (projects: readonly string[]) => `Starts on reviewed issues of ${projects.join(", ")} by itself`,
    deck: "Agent Deck",
    takeOff: "Take off",
    /** Which one, for whoever hears the button and does not see what it stands beside. */
    theDeckOf: (name: string) => `the Deck of ${name}`,
    takesOff: (name: string) =>
      `“Start in Agent Deck” on an issue will not offer ${name} any more, until its Deck tells its address again, as it does when it starts.`,
    did: {
      removed: (name: string) => `${name} was removed`,
      undecked: (name: string) => `The Deck of ${name} was taken off`,
    },
  },
  ja: {
    may: [
      "ここにあるパソコンのエージェントが、ページや課題を読み書きします。足すには、そのパソコンで",
      "を実行します。",
    ],
    none: "まだありません。",
    connected: "接続",
    lastUsed: "最後に使用",
    notUsed: "まだ使っていません",
    remove: "外す",
    removes: (name: string) => [
      `${name}からは何もできなくなり、コマンドで開いたブラウザもログアウトします。またつなぐときは、${name}で`,
      "を実行します。",
    ],
    knows: (sources: string) => `GitHubの${sources}のSecretを知っているので、外したあとでつなぎ直してください。`,
    takes: (projects) => `${projects.join("、")}のレビュー済みの課題を自分で始める`,
    deck: "Agent Deck",
    takeOff: "Deckを外す",
    theDeckOf: (name) => `（${name}）`,
    takesOff: (name: string) =>
      `課題の「Agent Deck で始める」に、${name}が出なくなります。${name}のDeckが次に起動してアドレスを知らせると、また出ます。`,
    did: {
      removed: (name: string) => `${name}を外しました`,
      undecked: (name: string) => `${name}のDeckを外しました`,
    },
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
    signed_out: "このブラウザは、さきほどログアウトされました。もう一度ログインしてください。",
    last_passkey: "最後の1つは外せません。先に別のパスキーを足してください。",
    invite_used: "この招待は、ほかの人が先に使いました。",
    invite_ended: "この招待リンクは、もう使えません。新しいリンクを送ってもらってください。",
    invite_gone: "この招待リンクは、もう使われたか、無効になっています。一覧を見直してください。",
    bad_name: "名前は1〜64文字で入れてください。",
  },
});
