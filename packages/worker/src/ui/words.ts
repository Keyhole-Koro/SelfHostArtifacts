import type { IssueState, PRIORITY_NAMES } from "@artifact/shared";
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
    idea: "An agent proposes a change to its screen",
    menu: "Menu",
    places: "In this project",
    trail: "Where this is",
    top: "Top",
    more: "All",
    change: "Change this screen",
    changeShort: "Change",
    leftPane: "Left pane",
    rightPane: "Right pane",
    close: "Close",
    back: "Back",
    undo: "Undo",
    chooseProject: "Choose a project",
    copy: "Copy",
    copied: "Copied",
    onlyLooks: "This browser only looks: it was signed in by a link from a computer.",
    signInToWrite: "Sign in to write",
  },
  ja: {
    home: "ホーム",
    search: "検索",
    notifications: "お知らせ",
    settings: "設定",
    projects: "プロジェクト",
    idea: "画面を変える提案があります",
    menu: "メニュー",
    places: "プロジェクトの中",
    trail: "この画面の場所",
    top: "トップ",
    more: "一覧",
    change: "画面を変える",
    changeShort: "変える",
    leftPane: "左ペイン",
    rightPane: "右ペイン",
    close: "閉じる",
    back: "戻る",
    undo: "元に戻す",
    chooseProject: "プロジェクトを選ぶ",
    copy: "コピー",
    copied: "コピーしました",
    onlyLooks: "このブラウザーは見るだけです。パソコンのリンクでログインしています。",
    signInToWrite: "ログインして書く",
  },
});

export interface KindWords {
  issues: string;
  pages: string;
  nIssues: (n: number) => string;
  nPages: (n: number) => string;
  states: Record<IssueState, string>;
  priorities: Record<(typeof PRIORITY_NAMES)[number], string>;
}

/** What the site keeps, and the values of its fields. */
export const KIND_WORDS = inLanguages<KindWords>({
  en: {
    issues: "Issues",
    pages: "Pages",
    nIssues: (n) => `${n} issue${n === 1 ? "" : "s"}`,
    nPages: (n) => `${n} page${n === 1 ? "" : "s"}`,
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
    nIssues: (n) => `${n}件の課題`,
    nPages: (n) => `${n}ページ`,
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
