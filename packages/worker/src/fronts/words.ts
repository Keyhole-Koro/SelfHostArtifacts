import type { FrontKind, Region } from "@codesk/shared";
import { type Html, html } from "../ui/html.ts";
import { inLanguages } from "../ui/lang.ts";
import type { Pane } from "../ui/screen.ts";
import type { KindWords } from "../ui/words.ts";
import type { MoveTo } from "./arranging.ts";
import type { Done } from "./done.ts";
import type { Standard } from "./standard.ts";

interface FrontWords {
  top: string;
  /** Where whoever receives what was made looks at one issue after the other. */
  review: string;
  toTry: string;
  // Blocks
  waiting: string;
  inFlight: string;
  nextUp: string;
  recentPages: string;
  all: string;
  fields: Record<string, string>;
  allOf: (n: number | string) => string;
  others: (n: number) => string;
  nothing: {
    issues: string;
    pages: string;
    values: string;
    waiting: string;
    /** Of what is picked: something else may wait. */
    waitingHere: string;
  };
  cannotShow: string;
  newerBlock: string;
  noPage: string;
  read: string;
  readOn: string;
  previous: string;
  next: string;
  doneOf: (done: number, all: number | string) => string;
  version: (n: number) => string;
  comments: (n: number) => string;
  notWaiting: string;
  /** That the owner has reviewed an issue, so that an agent takes it up by itself. */
  reviewed: string;
  notReviewed: string;
  /** That other issues have to be done before. */
  after: (keys: string) => string;
  /** Where nothing beside them says what "high" is about. */
  priorities: KindWords["priorities"];
  noMilestone: string;
  /** Of milestones that a block names: in a list, and in place of a number. */
  goneMilestone: (name: string) => string;
  gone: (names: readonly string[]) => string;
  /** What rows are called: what they are, if there is a word for that, and what narrows them. */
  narrowed: (rows: string, by: readonly string[]) => string;
  /** …and if they stand in groups, by what: a field, or a month. */
  inGroups: (rows: string, by: string) => string;
  month: string;
  /** Names of what stands side by side. */
  beside: (names: readonly string[]) => string;
  takeOff: (value: string) => string;
  /** In a project in which there is nothing yet; `sentences` are for an agent. */
  empty: { title: string; say: string; ask: string; sentences: (project: string) => readonly string[] };
  /** `answer` is how it begins; nothing where it has no words. */
  answered: (key: string, answer: string) => string;
  told: (key: string) => string;
  /** The issue has another state now. */
  settled: (key: string) => string;
  left: (key: string) => string;
  moved: (key: string, state: string) => string;
  deleted: (key: string) => string;
  trashed: string;
  // Changing the screen
  change: {
    title: string;
    close: string;
    ask: string;
    past: string;
    write: string;
    send: string;
    hint: string;
    left: string;
    takeAway: string;
    examples: string;
    /** For an agent: in a project with issues, and in one that has only pages. */
    sentences: Record<FrontKind, readonly string[]>;
    byHand: string;
    arrange: string;
    settings: string;
    switch: Record<Standard, string>;
    details: string;
    /** Above what agents would like to change in it, or have changed. */
    about: string;
    offered: string;
    preview: string;
    later: string;
    isNew: string;
    keep: string;
    unwanted: string;
    whyNot: string;
    sayWhy: string;
    current: string;
    began: string;
    turnedDown: string;
    /** To an idea that was turned down. */
    again: string;
    lapsed: string;
    withdrawn: string;
    waits: string;
    asked: (words: string) => string;
    /** What the owner said to an idea. */
    you: (words: string) => string;
    /** Before the whole address: an idea leads to a host to which the screen does not lead yet. */
    leads: (host: string) => string;
  };
  // The bar at the lower edge
  compare: {
    label: string;
    now: string;
    idea: string;
    use: string;
    not: string;
    close: string;
    doesNotFit: string;
    /** What becomes of the panes in a window that has no room for them. */
    narrow: Record<Pane | "folded", string>;
  };
  look: { label: string; of: (when: Html) => Html; first: string; back: string; close: string; undo: string };
  move: {
    label: string;
    say: string;
    /** On the buttons; "earlier" and "later" for what stands beside others in a line. */
    go: Record<Exclude<MoveTo, Region>, string>;
    /** Of the regions, for a window with one column. */
    wide: string;
    onWide: string;
    /** Where the block has just gone. That it was taken off, the history says in `deeds`. */
    placed: Record<Exclude<MoveTo, "off">, string>;
    /** Where it can stand, and why not everywhere. */
    anywhere: string;
    last: string;
    full: (regions: readonly string[]) => string;
    unfit: (what: string, regions: readonly string[]) => string;
    done: string;
    undo: string;
    here: string;
    regions: Record<Region, string>;
    /** What a block without a title is called, by what it shows, and which page. */
    blocks: Record<string, string>;
  };
  /** What the history says of what the owner did by hand. */
  deeds: {
    arranged: string;
    undid: (what: string) => string;
    removed: (names: readonly string[]) => string;
    returned: (when: string) => string;
    began: string;
    switched: Record<Standard, string>;
  };
  /** The parts of a screen that can change, and what can become of them (names.ts). */
  parts: {
    added: string;
    changed: string;
    moved: string;
    gone: string;
    folded: string;
    unfolded: string;
    line: (became: string, names: readonly string[]) => string;
    look: string;
    order: (region: string) => string;
    folds: string;
    /** Of a block that does not stand there any more. */
    lost: string;
  };
  /** What was just done (done.ts). What they have "made" of the screen themselves, the history says in `deeds`. */
  did: Record<
    Exclude<Done, "answered" | "told" | "settled" | "left" | "moved" | "deleted" | "made" | "placed">,
    string
  >;
  /** Something is undone, but not what was changed again since. */
  undoneExcept: (names: readonly string[]) => string;
  /** Nothing is, as all of it was. */
  notUndone: (names: readonly string[]) => string;
}

export const FRONT_WORDS = inLanguages<FrontWords>({
  en: {
    top: "Top",
    review: "Review",
    toTry: "To try",
    waiting: "Waiting for you",
    inFlight: "In flight",
    nextUp: "Next up",
    recentPages: "Recent pages",
    all: "All",
    fields: {
      title: "Title",
      key: "Key",
      state: "State",
      priority: "Priority",
      milestone: "Milestone",
      label: "Label",
      waiting: "Your turn",
      reviewed: "Review",
      blocked: "Blocked by",
      boxes: "Tasks",
      pulls: "Pull requests",
      opened: "Opened",
      updated: "Changed",
      created: "Published",
      version: "Version",
      by: "By",
      comments: "Comments",
    },
    allOf: (n) => `All ${n}`,
    others: (n) => `${n} more`,
    nothing: {
      issues: "There are none.",
      pages: "There are none yet.",
      values: "There are none yet.",
      waiting: "Nothing waits for your answer.",
      waitingHere: "Nothing here waits for your answer.",
    },
    cannotShow: "This could not be loaded. The rest of the screen is up to date.",
    newerBlock: "This version of the site cannot show this block.",
    noPage: "There is no page to show here yet.",
    read: "Read",
    readOn: "Read on",
    previous: "Previous",
    next: "Next",
    doneOf: (done, all) => `${done} of ${all}`,
    version: (n) => `v${n}`,
    comments: (n) => `${n} comment${n === 1 ? "" : "s"}`,
    notWaiting: "Not waiting",
    reviewed: "Reviewed",
    notReviewed: "Not reviewed",
    after: (keys) => `blocked by ${keys}`,
    priorities: {
      none: "No priority",
      urgent: "Urgent",
      high: "High priority",
      medium: "Medium priority",
      low: "Low priority",
    },
    noMilestone: "No milestone",
    goneMilestone: (name) => `There is no milestone “${name}” any more.`,
    gone: (names) => `${names.map((name) => `“${name}”`).join(", ")} ${names.length === 1 ? "is" : "are"} gone`,
    narrowed: (rows, by) => [rows, by.join(", ")].filter(Boolean).join(": "),
    inGroups: (rows, by) => `${rows} by ${by.toLowerCase()}`,
    month: "Month",
    beside: (names) => names.join(" / "),
    takeOff: (value) => `Show all again, not only ${value}`,
    empty: {
      title: "Nothing here yet",
      say: "Pages and issues of this project appear here as soon as there are some.",
      ask: "Tell your agent, for example",
      sentences: (project) => [
        `Write up the plan as a page in ${project}`,
        `File what is left to do as issues in ${project}`,
        `Make a page in ${project} of each document in this folder`,
      ],
    },
    answered: (key, answer) => `${key} is answered${answer && `: “${answer}”`}`,
    told: (key) => `Sent to ${key}`,
    settled: (key) => `${key} is off your list`,
    left: (key) => `${key} is left to the owner`,
    moved: (key, state) => `${key} is now in “${state}”`,
    deleted: (key) => `${key} is deleted`,
    trashed: "The page is in the trash",
    change: {
      title: "Change this screen",
      close: "Close",
      ask: "Ask",
      past: "History",
      write: "What should change?",
      send: "Send",
      hint: "The next agent that works on this project makes it so.",
      left: "Waiting for an agent",
      takeAway: "Take away",
      examples: "For example",
      sentences: {
        issues: [
          "Show how far the milestone is at the top",
          "Put the latest pages on the right",
          "Show only what is in progress",
        ],
        pages: [
          "Begin with the table of contents",
          "Put the latest pages on the right",
          "Put a link to the repository at the top",
        ],
      },
      byHand: "By hand",
      arrange: "Arrange the blocks",
      settings: "Members, GitHub and other settings",
      switch: {
        work: "Switch to a screen for issues",
        read: "Switch to a screen for reading",
        log: "Switch to a screen that begins with the newest page",
      },
      details: "The shape of this screen (JSON)",
      about: "About this screen",
      offered: "An agent proposes",
      preview: "Preview",
      later: "No, thanks",
      isNew: "Added by an agent",
      keep: "Keep",
      unwanted: "Remove",
      whyNot: "Why not?",
      sayWhy: "Say why",
      current: "Now",
      began: "The screen that this project began with",
      turnedDown: "Turned down",
      again: "Look at it again",
      lapsed: "Not answered",
      withdrawn: "Withdrawn",
      waits: "Waiting for you",
      asked: (words) => `“${words}”`,
      you: (words) => `You: “${words}”`,
      leads: (host) => `It adds a link to ${host}:`,
    },
    compare: {
      label: "Compare",
      now: "Now",
      idea: "Proposal",
      use: "Use it",
      not: "No, thanks",
      close: "Close",
      doesNotFit: "The screen has changed since, and this does not fit any more.",
      narrow: {
        left: "At this width, blocks at the left are in the menu.",
        right: "At this width, blocks at the right stand below the centre.",
        folded: "At this width, folding a pane changes nothing.",
      },
    },
    look: {
      label: "An earlier screen",
      of: (when) => html`The screen as of ${when}`,
      first: "The first screen",
      back: "Go back to it",
      close: "Close",
      undo: "Undo only this",
    },
    move: {
      label: "Arrange the blocks",
      say: "Drag a block, or choose one and use the buttons",
      go: { up: "Up", down: "Down", earlier: "Earlier", later: "Later", off: "Take off" },
      wide: "On a wide screen",
      onWide: " (on a wide screen)",
      placed: {
        header: "Moved to the header",
        left: "Moved to the left",
        centre: "Moved to the centre",
        right: "Moved to the right",
        footer: "Moved to the footer",
        up: "Moved up",
        down: "Moved down",
        earlier: "One place earlier",
        later: "One place later",
      },
      anywhere: "It can go anywhere",
      last: "The last block of the centre has to stay there",
      full: (regions) => `Full: ${regions.join(", ")}`,
      unfit: (_, regions) => `Not for this kind: ${regions.join(", ")}`,
      done: "Done",
      undo: "Undo all",
      here: "Place for a block",
      regions: { header: "Header", left: "Left", centre: "Centre", right: "Right", footer: "Footer" },
      blocks: {
        ask: "What waits",
        list: "List",
        pick: "Choice",
        facts: "Numbers",
        page: "Page",
        stopped: "The page to read next",
        newest: "The newest page",
        steps: "Next page",
      },
    },
    deeds: {
      arranged: "Arranged by hand",
      undid: (what) => `Taken back: ${what}`,
      removed: (names) => `Removed ${names.map((name) => `“${name}”`).join(", ")}`,
      returned: (when) => `Back to the screen as of ${when}`,
      began: "Back to the first screen",
      switched: {
        work: "Switched to a screen for issues",
        read: "Switched to a screen for reading",
        log: "Switched to a screen that begins with the newest page",
      },
    },
    parts: {
      added: "New",
      changed: "Changed",
      moved: "Moved",
      gone: "Taken away",
      folded: "Folded",
      unfolded: "Unfolded",
      line: (became, names) => `${became}: ${names.join(", ")}`,
      look: "sign and colour",
      order: (region) => `the order (${region})`,
      folds: "which panes are folded",
      lost: "a block that is gone",
    },
    did: {
      changed: "The screen is changed",
      kept: "It stays",
      refused: "Turned down",
      explained: "The next agent will read why",
      wished: "Kept for the next agent",
      unwished: "Taken away",
      arranged: "The new arrangement is in use",
      undone: "Undone",
      gone: "It was gone already",
      same: "The screen is like that already",
      nothing: "Nothing was left to undo",
    },
    undoneExcept: (names) => `Undone, except what was changed again since: ${names.join(", ")}`,
    notUndone: (names) => `Not undone, since this was changed again: ${names.join(", ")}`,
  },
  ja: {
    top: "トップ",
    review: "レビュー",
    toTry: "試すこと",
    waiting: "判断待ち",
    inFlight: "動いている課題",
    nextUp: "次の課題",
    recentPages: "最近のページ",
    all: "すべて",
    fields: {
      title: "タイトル",
      key: "番号",
      state: "状態",
      priority: "優先度",
      milestone: "マイルストーン",
      label: "ラベル",
      waiting: "判断待ち",
      reviewed: "レビュー",
      blocked: "先にする課題",
      boxes: "作業",
      pulls: "PR",
      opened: "作成",
      updated: "更新",
      created: "公開",
      version: "版",
      by: "作成者",
      comments: "コメント",
    },
    allOf: (n) => `${n}件をすべて見る`,
    others: (n) => `ほか${n}件`,
    nothing: {
      issues: "いまはありません。",
      pages: "まだありません。",
      values: "まだありません。",
      waiting: "判断待ちはありません。",
      waitingHere: "条件に合う判断待ちはありません。",
    },
    cannotShow: "読み込めませんでした。ほかの部分は最新です。",
    newerBlock: "この版のサイトでは表示できないブロックです。",
    noPage: "ここに表示するページは、まだありません。",
    read: "読む",
    readOn: "続きを読む",
    previous: "前",
    next: "次",
    doneOf: (done, all) => `${done}/${all}`,
    version: (n) => `第${n}版`,
    comments: (n) => `コメント${n}件`,
    notWaiting: "判断待ちでない",
    reviewed: "レビュー済み",
    notReviewed: "未レビュー",
    after: (keys) => `${keys}の完了待ち`,
    priorities: { none: "優先度なし", urgent: "緊急", high: "優先度高", medium: "優先度中", low: "優先度低" },
    noMilestone: "マイルストーンなし",
    goneMilestone: (name) => `マイルストーン「${name}」は、もうありません。`,
    gone: (names) => `${names.map((name) => `「${name}」`).join("")}はもうありません`,
    narrowed: (rows, by) => [rows, by.join("、")].filter(Boolean).join("："),
    inGroups: (rows, by) => `${rows}（${by}別）`,
    month: "月",
    beside: (names) => names.join("・"),
    takeOff: (value) => `「${value}」の絞り込みを外す`,
    empty: {
      title: "まだ何もありません",
      say: "このプロジェクトのページや課題ができると、ここに表示されます。",
      ask: "エージェントへの頼み方の例",
      sentences: (project) => [
        `いまの計画を、${project}のページにまとめて`,
        `残っている作業を、${project}の課題にして`,
        `このフォルダーの資料を、${project}のページにして`,
      ],
    },
    answered: (key, answer) => `${key}に${answer && `「${answer}」と`}答えました`,
    told: (key) => `${key}に伝えました`,
    settled: (key) => `${key}は判断不要にしました`,
    left: (key) => `${key}の質問をオーナーに任せました`,
    moved: (key, state) => `${key}を${state}にしました`,
    deleted: (key) => `${key}を削除しました`,
    trashed: "ページをゴミ箱に入れました",
    change: {
      title: "画面を変える",
      close: "閉じる",
      ask: "依頼",
      past: "履歴",
      write: "どう変えますか？",
      send: "依頼する",
      hint: "次にこのプロジェクトで働くエージェントが変えます。",
      left: "エージェントを待っています",
      takeAway: "取り消す",
      examples: "依頼の例",
      sentences: {
        issues: ["マイルストーンの進み具合を、上に出して", "新しいページを、右に並べて", "進行中の課題だけにして"],
        pages: ["目次のページを、最初に出して", "新しいページを、右に並べて", "リポジトリへのリンクを、上に出して"],
      },
      byHand: "自分で変える",
      arrange: "ブロックの配置を変える",
      settings: "メンバーやGitHubなどの設定",
      switch: {
        work: "課題が中心の画面に切り替える",
        read: "ページを順に読む画面に切り替える",
        log: "新しいページから並ぶ画面に切り替える",
      },
      details: "画面の定義（JSON）",
      about: "この画面について",
      offered: "エージェントの提案",
      preview: "プレビュー",
      later: "見送る",
      isNew: "エージェントが追加",
      keep: "残す",
      unwanted: "外す",
      whyNot: "見送る理由",
      sayWhy: "理由を書く",
      current: "現在",
      began: "このプロジェクトは、この画面から始まりました",
      turnedDown: "見送り",
      again: "もう一度見る",
      lapsed: "返事なし",
      withdrawn: "取り下げ",
      waits: "返事待ち",
      asked: (words) => `「${words}」`,
      you: (words) => `あなた：「${words}」`,
      leads: (host) => `${host}へのリンクが加わります：`,
    },
    compare: {
      label: "提案を見比べる",
      now: "現在",
      idea: "提案",
      use: "適用",
      not: "見送る",
      close: "閉じる",
      doesNotFit: "提案のあとで画面が変わったため、もう適用できません。",
      narrow: {
        left: "この幅では、左のブロックはメニューに表示されます。",
        right: "この幅では、右のブロックは中央の下に並びます。",
        folded: "この幅では、ペインを折りたたんでも変わりません。",
      },
    },
    look: {
      label: "前の画面",
      of: (when) => html`${when}の画面`,
      first: "最初の画面",
      back: "この画面に戻す",
      close: "閉じる",
      undo: "この変更だけ取り消す",
    },
    move: {
      label: "配置を変える",
      say: "ブロックをつかんで動かすか、選んでからボタンで動かします",
      go: { up: "上へ", down: "下へ", earlier: "前へ", later: "後ろへ", off: "外す" },
      wide: "広い画面での場所",
      onWide: "（広い画面で）",
      placed: {
        header: "ヘッダーに移しました",
        left: "左に移しました",
        centre: "中央に移しました",
        right: "右に移しました",
        footer: "フッターに移しました",
        up: "上に移しました",
        down: "下に移しました",
        earlier: "前に移しました",
        later: "後ろに移しました",
      },
      anywhere: "どこにでも置けます",
      last: "中央の最後の1つなので、動かせません",
      full: (regions) => `${regions.join("・")}はいっぱいです`,
      unfit: (what, regions) => `${what}は${regions.join("・")}に置けません`,
      done: "完了",
      undo: "すべて取り消す",
      here: "ここに置けます",
      regions: { header: "ヘッダー", left: "左", centre: "中央", right: "右", footer: "フッター" },
      blocks: {
        ask: "判断待ち",
        list: "一覧",
        pick: "絞り込み",
        facts: "数字",
        page: "ページ",
        stopped: "次に読むページ",
        newest: "最新のページ",
        steps: "前後のページ",
      },
    },
    deeds: {
      arranged: "配置を変更しました",
      undid: (what) => `取り消し：${what}`,
      removed: (names) => `「${names.join("」「")}」を外しました`,
      returned: (when) => `${when}の画面に戻しました`,
      began: "最初の画面に戻しました",
      switched: {
        work: "課題が中心の画面に切り替えました",
        read: "ページを順に読む画面に切り替えました",
        log: "新しいページから並ぶ画面に切り替えました",
      },
    },
    parts: {
      added: "追加",
      changed: "変更",
      moved: "移動",
      gone: "外す",
      folded: "折りたたむ",
      unfolded: "開く",
      line: (became, names) => `${became}：${names.join("、")}`,
      look: "マークと色",
      order: (region) => `並び順（${region}）`,
      folds: "ペインの開閉",
      lost: "もうないブロック",
    },
    did: {
      changed: "画面を変更しました",
      kept: "このまま残します",
      refused: "見送りました",
      explained: "理由を伝えます",
      wished: "次のエージェントに伝えます",
      unwished: "依頼を取り消しました",
      arranged: "配置を変更しました",
      undone: "元に戻しました",
      gone: "もう外れています",
      same: "もうその画面になっています",
      nothing: "元に戻すものは残っていません",
    },
    undoneExcept: (names) => `元に戻しました。あとで変わったものは、そのままです：${names.join("、")}`,
    notUndone: (names) => `あとで変わったので、元に戻していません：${names.join("、")}`,
  },
});
