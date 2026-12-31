import type { IssueState, PRIORITY_NAMES } from "@codesk/shared";
import { inLanguages } from "./lang.ts";

// The words that many screens share. Each screen has its own beside it, in words.ts of its folder.
//
// They are what the reader sees and does, in the words that they would use themselves: a button says what it does
// ("Add a page"), and nothing is explained that the screen shows already.

export const FRAME_WORDS = inLanguages({
  en: {
    home: "Home",
    search: "Search",
    notifications: "Notifications",
    settings: "Settings",
    projects: "Projects",
    idea: "An agent proposes a change",
    dock: "Main places",
    menu: "Menu",
    places: "In this project",
    trail: "Where this is",
    top: "Top",
    change: "Change this screen",
    screen: "Screen",
    leftPane: "Left pane",
    rightPane: "Right pane",
    close: "Close",
    back: "Back",
    undo: "Undo",
    copy: "Copy",
    copied: "Copied",
    onlyLooks: "This browser only looks: it was signed in by a link from a computer.",
    signInToWrite: "Sign in to write",
    alarms: "Urgent",
    yourTurn: "Your turn",
    othersToo: (n: number) => `${n} more`,
  },
  ja: {
    home: "ホーム",
    search: "検索",
    notifications: "お知らせ",
    settings: "設定",
    projects: "プロジェクト",
    idea: "提案があります",
    dock: "主な行き先",
    menu: "メニュー",
    places: "プロジェクトの中",
    trail: "この画面の場所",
    top: "トップ",
    change: "画面を変える",
    screen: "画面",
    leftPane: "左ペイン",
    rightPane: "右ペイン",
    close: "閉じる",
    back: "戻る",
    undo: "元に戻す",
    copy: "コピー",
    copied: "コピーしました",
    onlyLooks: "このブラウザは見るだけです。パソコンのリンクでログインしています。",
    signInToWrite: "ログインして書く",
    alarms: "緊急",
    yourTurn: "あなたの番",
    othersToo: (n: number) => `ほか${n}件`,
  },
});

export interface KindWords {
  issues: string;
  pages: string;
  nPages: (n: number) => string;
  nIssues: (n: number) => string;
  states: Record<IssueState, string>;
  priorities: Record<(typeof PRIORITY_NAMES)[number], string>;
}

/** What the site keeps, and the values of its fields. */
export const KIND_WORDS = inLanguages<KindWords>({
  en: {
    issues: "Issues",
    pages: "Pages",
    nPages: (n) => `${n} page${n === 1 ? "" : "s"}`,
    nIssues: (n) => `${n} issue${n === 1 ? "" : "s"}`,
    states: {
      backlog: "Backlog",
      todo: "Not begun",
      in_progress: "In progress",
      in_review: "In review",
      done: "Done",
      canceled: "Canceled",
    },
    priorities: { none: "No priority", urgent: "Urgent", high: "High", medium: "Medium", low: "Low" },
  },
  ja: {
    issues: "課題",
    pages: "ページ",
    nPages: (n) => `${n}ページ`,
    nIssues: (n) => `${n}件`,
    states: {
      backlog: "バックログ",
      todo: "未着手",
      in_progress: "進行中",
      in_review: "レビュー待ち",
      done: "完了",
      canceled: "取りやめ",
    },
    priorities: { none: "優先度なし", urgent: "緊急", high: "高", medium: "中", low: "低" },
  },
});
