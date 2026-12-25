import { type FrontKind, type IssueState, OPEN_STATES, type Region, type Where } from "@artifact/shared";
import { type Html, html } from "../ui/html.ts";
import { inLanguages, type Lang } from "../ui/lang.ts";
import { KIND_WORDS, type KindWords } from "../ui/words.ts";
import type { Done } from "./done.ts";

type Priority = keyof KindWords["priorities"];

interface FrontWords {
  top: string;
  // Blocks
  waiting: string;
  inFlight: string;
  nextUp: string;
  recentPages: string;
  all: string;
  fields: Record<string, string>;
  allOf: (n: number) => string;
  others: (n: number) => string;
  nothing: { issues: string; pages: string; values: string };
  cannotShow: string;
  newerBlock: string;
  noPage: string;
  read: string;
  readOn: string;
  /** How many pages of all they have read. */
  pagesRead: (n: number, all: number) => string;
  previous: string;
  next: string;
  doneOf: (done: number, all: number) => string;
  version: (n: number) => string;
  comments: (n: number) => string;
  notWaiting: string;
  /** That other issues have to be done before. */
  after: (keys: string) => string;
  /** Where nothing beside them says what "high" is about. */
  priorities: Record<Priority, string>;
  noMilestone: string;
  /** What rows are called: what they are, if there is a word for that, and what narrows them. */
  narrowed: (rows: string, by: readonly string[]) => string;
  takeOff: (value: string) => string;
  // An empty project
  emptyTitle: string;
  emptySay: string;
  emptyAsk: string;
  answered: (key: string) => string;
  /** Beside "HAR-12 is answered". */
  open: string;
  /** The issue has another state now. */
  moved: (key: string) => string;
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
    sentences: readonly string[];
    byHand: string;
    arrange: string;
    details: string;
    offered: string;
    preview: string;
    later: string;
    isNew: string;
    keep: string;
    unwanted: string;
    whyNot: string;
    current: string;
    began: string;
    turnedDown: string;
    lapsed: string;
    withdrawn: string;
    waits: string;
    asked: (words: string) => string;
  };
  // The bar at the lower edge
  compare: { label: string; now: string; idea: string; use: string; not: string; close: string; doesNotFit: string };
  look: { label: string; of: (when: Html) => Html; first: string; back: string; close: string };
  move: {
    label: string;
    say: string;
    pick: string;
    done: string;
    undo: string;
    earlier: string;
    later: string;
    off: string;
    here: string;
    regions: Record<Region, string>;
    /** What a block without a title is called, by what it shows. */
    blocks: Record<string, string>;
  };
  /** What the history says of what the owner did by hand. */
  deeds: { arranged: string; undid: (what: string) => string; returned: (what: string) => string; began: string };
  /** What was just done (done.ts). */
  did: Record<Exclude<Done, "answered" | "moved">, string>;
  /** Why something could not be done, by the code of the refusal. */
  problems: Record<string, string>;
}

export const FRONT_WORDS = inLanguages<FrontWords>({
  en: {
    top: "Top",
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
    nothing: { issues: "There are none.", pages: "There are none yet.", values: "There are none yet." },
    cannotShow: "This could not be loaded. The rest of the screen is up to date.",
    newerBlock: "This version of the site cannot show this block.",
    noPage: "There is no page to show here yet.",
    read: "Read",
    readOn: "Read on",
    pagesRead: (n, all) => (n < all ? `${n} of ${all} pages read` : `All ${all} pages read`),
    previous: "Previous",
    next: "Next",
    doneOf: (done, all) => `${done} of ${all}`,
    version: (n) => `v${n}`,
    comments: (n) => `${n} comment${n === 1 ? "" : "s"}`,
    notWaiting: "Not waiting",
    after: (keys) => `blocked by ${keys}`,
    priorities: {
      none: "No priority",
      urgent: "Urgent",
      high: "High priority",
      medium: "Medium priority",
      low: "Low priority",
    },
    noMilestone: "No milestone",
    narrowed: (rows, by) => [rows, by.join(", ")].filter(Boolean).join(": "),
    takeOff: (value) => `Show all again, not only ${value}`,
    emptyTitle: "Nothing here yet",
    emptySay: "Pages and issues of this project appear here as soon as there are some.",
    emptyAsk: "Tell your agent, for example:",
    answered: (key) => `${key} is answered`,
    open: "Open",
    moved: (key) => `The state of ${key} is changed`,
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
      sentences: [
        "Show how far the milestone is at the top",
        "Put the latest pages on the right",
        "Show only what is in progress",
      ],
      byHand: "By hand",
      arrange: "Arrange the blocks",
      details: "The shape of this screen (JSON)",
      offered: "An agent proposes",
      preview: "Preview",
      later: "No, thanks",
      isNew: "Added by an agent",
      keep: "Keep",
      unwanted: "Remove",
      whyNot: "Why not? (optional)",
      current: "Now",
      began: "The screen that every project begins with",
      turnedDown: "Turned down",
      lapsed: "Not answered",
      withdrawn: "Withdrawn",
      waits: "Waiting for you",
      asked: (words) => `“${words}”`,
    },
    compare: {
      label: "Compare",
      now: "Now",
      idea: "Proposal",
      use: "Use it",
      not: "No, thanks",
      close: "Close",
      doesNotFit: "The screen has changed since, and this does not fit any more.",
    },
    look: {
      label: "An earlier screen",
      of: (when) => html`The screen as of ${when}`,
      first: "The first screen",
      back: "Go back to it",
      close: "Close",
    },
    move: {
      label: "Arrange the blocks",
      say: "Drag a block, or choose one and then its place",
      pick: "Choose its place",
      done: "Done",
      undo: "Undo all",
      earlier: "One place earlier",
      later: "One place later",
      off: "Take this block off the screen",
      here: "Place for a block",
      regions: { header: "Header", left: "Left", centre: "Centre", right: "Right", footer: "Footer" },
      blocks: { ask: "What waits", list: "List", pick: "Choice", facts: "Numbers", page: "Page", steps: "Next page" },
    },
    deeds: {
      arranged: "Arranged by hand",
      undid: (what) => `Taken back: ${what}`,
      returned: (what) => `Back to “${what}”`,
      began: "Back to the first screen",
    },
    did: {
      changed: "The screen is changed",
      kept: "It stays",
      took: "Removed",
      refused: "Turned down",
      wished: "Kept for the next agent",
      unwished: "Taken away",
      returned: "The earlier screen is back",
      arranged: "The new arrangement is in use",
      undone: "Undone",
    },
    problems: {
      decided: "This was decided already.",
      does_not_fit: "The screen has changed since, and this does not fit any more.",
      changed_meanwhile: "The screen was changed in the meantime. Look at it again.",
      bad_change: "There is no such screen any more.",
      bad_front: "It does not fit there.",
      nothing_there: "There is nothing in this project yet.",
      stale_page: "This page is out of date. Load it again.",
    },
  },
  ja: {
    top: "トップ",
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
    nothing: { issues: "いまはありません。", pages: "まだありません。", values: "まだありません。" },
    cannotShow: "読み込めませんでした。ほかの部分は最新です。",
    newerBlock: "この版のサイトでは表示できないブロックです。",
    noPage: "ここに表示するページは、まだありません。",
    read: "読む",
    readOn: "続きを読む",
    pagesRead: (n, all) => (n < all ? `${all}ページ中${n}ページを読みました` : `${all}ページすべてを読みました`),
    previous: "前",
    next: "次",
    doneOf: (done, all) => `${done}/${all}`,
    version: (n) => `第${n}版`,
    comments: (n) => `コメント${n}件`,
    notWaiting: "判断待ちでない",
    after: (keys) => `${keys}の完了待ち`,
    priorities: { none: "優先度なし", urgent: "緊急", high: "優先度高", medium: "優先度中", low: "優先度低" },
    noMilestone: "マイルストーンなし",
    narrowed: (rows, by) => [rows, by.join("、")].filter(Boolean).join("："),
    takeOff: (value) => `「${value}」の絞り込みを外す`,
    emptyTitle: "まだ何もありません",
    emptySay: "このプロジェクトのページや課題ができると、ここに表示されます。",
    emptyAsk: "エージェントに、たとえばこう頼んでください。",
    answered: (key) => `${key}に答えました`,
    open: "開く",
    moved: (key) => `${key}の状態を変えました`,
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
      sentences: ["マイルストーンの進み具合を、上に出して", "新しいページを、右に並べて", "進行中の課題だけにして"],
      byHand: "自分で変える",
      arrange: "ブロックの配置を変える",
      details: "画面の定義（JSON）",
      offered: "エージェントの提案",
      preview: "プレビュー",
      later: "見送る",
      isNew: "エージェントが追加",
      keep: "残す",
      unwanted: "外す",
      whyNot: "見送る理由（書かなくてもかまいません）",
      current: "現在",
      began: "どのプロジェクトも、この画面から始まります",
      turnedDown: "見送り",
      lapsed: "返事なし",
      withdrawn: "取り下げ",
      waits: "返事待ち",
      asked: (words) => `「${words}」`,
    },
    compare: {
      label: "提案を見比べる",
      now: "現在",
      idea: "提案",
      use: "適用",
      not: "見送る",
      close: "閉じる",
      doesNotFit: "提案のあとで画面が変わったため、もう適用できません。",
    },
    look: {
      label: "前の画面",
      of: (when) => html`${when}の画面`,
      first: "最初の画面",
      back: "この画面に戻す",
      close: "閉じる",
    },
    move: {
      label: "配置を変える",
      say: "ブロックをつかんで動かすか、選んでから移動先を選びます",
      pick: "移動先を選んでください",
      done: "完了",
      undo: "すべて取り消す",
      earlier: "1つ前へ移動",
      later: "1つ後ろへ移動",
      off: "このブロックを外す",
      here: "ここに置けます",
      regions: { header: "ヘッダー", left: "左", centre: "中央", right: "右", footer: "フッター" },
      blocks: { ask: "判断待ち", list: "一覧", pick: "絞り込み", facts: "数字", page: "ページ", steps: "前後のページ" },
    },
    deeds: {
      arranged: "配置を変更",
      undid: (what) => `取り消し：${what}`,
      returned: (what) => `「${what}」の時点に戻した`,
      began: "最初の画面に戻した",
    },
    did: {
      changed: "画面を変更しました",
      kept: "このまま残します",
      took: "外しました",
      refused: "提案を見送りました",
      wished: "次のエージェントに伝えます",
      unwished: "依頼を取り消しました",
      returned: "前の画面に戻しました",
      arranged: "配置を変更しました",
      undone: "元に戻しました",
    },
    problems: {
      decided: "この提案には、もう返事をしています。",
      does_not_fit: "提案のあとで画面が変わったため、もう適用できません。",
      changed_meanwhile: "その間に画面が変わりました。もう一度見てください。",
      bad_change: "その画面は、もうありません。",
      bad_front: "そこには置けません。",
      nothing_there: "このプロジェクトには、まだ何もありません。",
      stale_page: "ページが古くなっています。読み込み直してください。",
    },
  },
});

/**
 * What rows are called, by what they have in common: issues in review and in progress are "in flight", those of a milestone
 * are called like it. A block without a title is named so, a group in a list, and what somebody picked.
 */
export function nameOfRows(lang: Lang, of: FrontKind, where: Where = {}): string {
  const t = FRONT_WORDS[lang];
  const words = (field: string) => [where[field] ?? []].flat().map(String);
  const priorities = words("priority").map((name) => t.priorities[name as Priority] ?? name);
  const by = [...words("milestone"), ...words("label"), ...priorities];
  const are = where["waiting"] === true ? t.waiting : nameOfStates(lang, words("state") as IssueState[]);
  if (are || by.length) return t.narrowed(are, by);
  return where["waiting"] === false ? t.notWaiting : KIND_WORDS[lang][of];
}

function nameOfStates(lang: Lang, states: IssueState[]): string {
  const t = FRONT_WORDS[lang];
  const allIn = (...some: IssueState[]) => states.length > 1 && states.every((state) => some.includes(state));
  if (allIn("in_review", "in_progress")) return t.inFlight;
  if (allIn("todo", "backlog")) return t.nextUp;
  // Nobody has to be told that all open ones are there.
  if (OPEN_STATES.every((state) => states.includes(state))) return "";
  return t.narrowed(
    "",
    states.map((state) => KIND_WORDS[lang].states[state] ?? state),
  );
}

/** What a value is called beside the name of its field. Our own words are in the reader's language, those of people stay. */
export function nameOfValue(lang: Lang, field: string, value: string | boolean): string {
  const t = FRONT_WORDS[lang];
  const { states, priorities } = KIND_WORDS[lang];
  if (field === "state") return states[value as IssueState] ?? String(value);
  if (field === "priority") return priorities[value as Priority] ?? String(value);
  if (field === "waiting") return value ? t.waiting : t.notWaiting;
  return String(value);
}
