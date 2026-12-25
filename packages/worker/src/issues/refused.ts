import type { IssueState } from "@artifact/shared";
import { firstLine } from "../render/markdown.ts";
import { inLanguages } from "../ui/lang.ts";
import type { Refused } from "../ui/refused.ts";
import { KIND_WORDS } from "../ui/words.ts";

/** What the refusals of an answer tell beside their words (questions.ts). */
interface About {
  issue: string;
  /** What was decided. Null: somebody found that there was nothing to decide. */
  decided: string | null;
  state: IssueState;
}

/** For who answers, or changes an issue, on a screen that others were faster than. */
export const ISSUE_REFUSED = inLanguages<Refused<About>>({
  en: {
    settled: ({ issue, decided }) =>
      decided ? `${issue} is answered already: “${short(decided)}”` : `${issue} is off the list: nothing to decide.`,
    closed: ({ issue, state }) => `${issue} is closed: ${KIND_WORDS.en.states[state]}. To answer, open it again first.`,
    which_question: "Something was asked here meanwhile. Read it before you decide.",
    question_changed: "The question was changed while you were reading it. Read it again before you decide.",
    nothing_asked: "Nothing waits for a decision here any more.",
    empty: "Pick a choice, or write your answer.",
  },
  ja: {
    settled: ({ issue, decided }) =>
      decided ? `${issue}には、もう「${short(decided)}」と答えています。` : `${issue}は、もう判断不要になっています。`,
    closed: ({ issue, state }) =>
      `${issue}は「${KIND_WORDS.ja.states[state]}」になっています。答えるなら、先に状態を戻してください。`,
    which_question: "そのあいだに、ほかの質問が増えました。読んでから答えてください。",
    question_changed: "読んでいるあいだに、質問が書き直されました。もう一度読んでから答えてください。",
    nothing_asked: "判断を待っているものは、もうありません。",
    empty: "答えを選ぶか、書いてください。",
    not_found: "この課題か質問は、もうありません。",
    not_owner: "答えられるのはオーナーだけです。",
    read_only: "この課題を変えられるのは、プロジェクトを編集できる人だけです。",
    stale_page: "ページが古くなっています。読み込み直してください。",
    busy: "ほかの変更と重なりました。もう一度試してください。",
  },
});

const short = (decided: string): string => firstLine(decided, 60);
