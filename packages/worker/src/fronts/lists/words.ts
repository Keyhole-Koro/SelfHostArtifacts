import type { FrontKind } from "@rolltop/shared";
import { inLanguages } from "../../ui/lang.ts";

interface ListWords {
  find: Record<FrontKind, string>;
  narrow: string;
  /** All issues that are not closed. */
  open: string;
  newIssue: string;
  settings: string;
  notUsed: string;
  begin: string;
  readingOrder: string;
  newest: string;
  order: string;
  /** How the issues are shown: under each other, or on a board. */
  view: string;
  asList: string;
  asBoard: string;
  /** A new issue that begins in a state, for whoever does not see its column. */
  newIn: (state: string) => string;
  states: string;
  /** Said to whoever has agents that could make some. */
  noPages: string;
  nothingFits: string;
  showAll: string;
  /** The way on from the list of what waits, when nothing does. */
  showOpen: string;
  parts: string;
  before: string;
  after: string;
  part: (from: number, to: number, all: number) => string;
  isPublic: string;
  forSome: string;
  noProject: string;
}

/** What the full lists of a project say, besides what its front says too. */
export const LIST_WORDS = inLanguages<ListWords>({
  en: {
    find: { issues: "Find an issue", pages: "Find a page" },
    narrow: "Filter",
    open: "Open",
    newIssue: "New issue",
    settings: "Settings of issues",
    notUsed: "This project has no issues yet.",
    begin: "Begin with issues",
    readingOrder: "Reading order",
    newest: "Newest first",
    order: "Order",
    view: "View",
    asList: "List",
    asBoard: "Board",
    newIn: (state) => `New issue: ${state}`,
    states: "States",
    noPages: "There are no pages yet. Tell an agent “make a page of this”, and it publishes the first one here.",
    nothingFits: "Nothing fits.",
    showAll: "Show all",
    showOpen: "Show the open issues",
    parts: "Parts of the list",
    before: "Previous",
    after: "Next",
    part: (from, to, all) => `${from}–${to} of ${all}`,
    isPublic: "Public link",
    forSome: "Only for some",
    noProject: "Without a project",
  },
  ja: {
    find: { issues: "課題を検索", pages: "ページを検索" },
    narrow: "絞り込み",
    open: "未完了",
    newIssue: "新しい課題",
    settings: "課題の設定",
    notUsed: "このプロジェクトでは、まだ課題を使っていません。",
    begin: "課題を使い始める",
    readingOrder: "読む順",
    newest: "新しい順",
    order: "並べ方",
    view: "見せ方",
    asList: "一覧",
    asBoard: "ボード",
    newIn: (state) => `新しい課題：${state}`,
    states: "状態",
    noPages: "まだページがありません。「これをページにして」のように頼むと、エージェントが最初のページを公開します。",
    nothingFits: "条件に合うものはありません。",
    showAll: "すべて表示",
    showOpen: "未完了の課題を見る",
    parts: "一覧の続き",
    before: "前へ",
    after: "次へ",
    part: (from, to, all) => `${from}〜${to}件目（全${all}件）`,
    isPublic: "公開リンクあり",
    forSome: "一部の人だけ",
    noProject: "プロジェクトなし",
  },
});
