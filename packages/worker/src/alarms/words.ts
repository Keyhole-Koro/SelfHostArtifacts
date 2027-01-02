import { inLanguages } from "../ui/lang.ts";

export const ALARM_WORDS = inLanguages({
  en: {
    since: ["Since ", ""],
    notBegun: "Nobody has begun with it yet.",
    goesOn: "It is being worked on. There is nothing for you to do now.",
    nothing: "There is nothing for you to do now.",
    toReceive: "What was made waits for you to look at it.",
    answer: "Answer",
    look: "Look at it",
    openPull: (n: string) => `Open pull request ${n}`,
    hush: "Do not ring until 8:00",
    hushed: (until: string) => `It does not ring until ${until}.`,
    silent: "No phone and no computer of yours rings for this.",
    letRing: "Let one ring",

    found: "Urgent: something was found",
    waitsNow: "Urgent: your turn",
    waitsStill: "Urgent: it is still your turn",
    trying: "This is how it rings",
    tryingSays: "You hear this when something urgent waits for you.",

    bells: "Ring when something is urgent",
    bellsAre: "This browser then tells you so, also while no page of CoDesk is open.",
    noBells: "Nothing rings yet.",
    added: "Since",
    ringHere: "Ring here",
    try: "Try it",
    remove: "Stop",
    removes: (name: string) => `${name} does not ring any more.`,
    did: {
      rings: "This browser rings from now on",
      silent: "It does not ring any more",
      tried: (n: string) => (n === "1" ? "Rang in 1 browser" : `Rang in ${n} browsers`),
      untried: "None has rung. Take it off the list there, and let it ring anew.",
    },
  },
  ja: {
    since: ["", "から"],
    notBegun: "まだ、だれも始めていません。",
    goesOn: "進めています。いま、あなたがすることはありません。",
    nothing: "いま、あなたがすることはありません。",
    toReceive: "できたものが、あなたの確認を待っています。",
    answer: "答える",
    look: "確認する",
    openPull: (n: string) => `プルリクエスト${n}を開く`,
    hush: "朝8時まで鳴らさない",
    hushed: (until: string) => `${until}まで鳴りません。`,
    silent: "この知らせで鳴る携帯やパソコンは、まだありません。",
    letRing: "鳴らすようにする",

    found: "緊急：見つかりました",
    waitsNow: "緊急：あなたの番です",
    waitsStill: "緊急：まだ、あなたの番です",
    trying: "このように鳴ります",
    tryingSays: "緊急のことが、あなたを待っているときに届きます。",

    bells: "緊急のときに鳴らす",
    bellsAre: "CoDeskを開いていなくても、このブラウザが知らせます。",
    noBells: "鳴るものは、まだありません。",
    added: "追加",
    ringHere: "ここで鳴らす",
    try: "試しに鳴らす",
    remove: "やめる",
    removes: (name: string) => `${name}では、鳴らなくなります。`,
    did: {
      rings: "このブラウザで鳴るようになりました",
      silent: "鳴らないようにしました",
      tried: (n: string) => `${n}台で鳴らしました`,
      untried: "どれも鳴りませんでした。その機器でいったんやめて、もう一度「ここで鳴らす」を押してください。",
    },
  },
});

/** What the script says beside the button (bell.browser.ts). */
export const BELL_WORDS = inLanguages({
  en: {
    here: "this one",
    onHome: "On an iPhone or iPad: tap Share, then “Add to Home Screen”. Open CoDesk from there, and press this again.",
    cannot: "This browser cannot do that.",
    denied:
      "This browser does not let CoDesk tell you anything. Allow notifications for it in the settings of the browser.",
    failed: "That did not work. Try again.",
  },
  ja: {
    here: "これ",
    onHome:
      "iPhoneとiPadでは、共有のボタンから「ホーム画面に追加」を選びます。追加したCoDeskを開いて、もう一度ここを押してください。",
    cannot: "このブラウザでは鳴らせません。",
    denied: "このブラウザで、CoDeskからのお知らせが止められています。ブラウザの設定で許可してください。",
    failed: "うまくいきませんでした。もう一度試してください。",
  },
});
