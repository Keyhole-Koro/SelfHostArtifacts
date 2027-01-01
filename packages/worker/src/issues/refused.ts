import { type IssueState, MAX_ISSUE_COMMENT, MAX_ISSUE_FILE_BYTES, MAX_ISSUE_LABELS } from "@codesk/shared";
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

/** To the issue that a refusal is about. */
export const toIssue = ({ issue }: Partial<About>): string | undefined => issue && `/issues/${issue}`;

/** For who answers, or changes an issue, on a screen that others were faster than. */
export const ISSUE_REFUSED = inLanguages<Refused<About>>({
  en: {
    settled: ({ issue, decided }) =>
      decided
        ? `${issue} is answered already${short(decided, (words) => `: “${words}”`)}`
        : `${issue} is off the list: nothing to decide.`,
    closed: ({ issue, state }) => `${issue} is closed: ${KIND_WORDS.en.states[state]}. To answer, open it again first.`,
    which_question: "Something was asked here meanwhile. Read it before you decide.",
    question_changed: "The question was changed while you were reading it. Read it again before you decide.",
    nothing_asked: "Nothing waits for a decision here any more.",
    gone_on: ({ issue }) => `${issue} has moved on since, so this can’t be undone. Write a comment instead.`,
    begun: ({ issue, state }) =>
      `${issue} is “${KIND_WORDS.en.states[state]}” already, so no agent has to start on it.`,
    changed_since: ({ issue }) =>
      `${issue} changed while you were reading it. Read it again before you mark it as reviewed.`,
    not_in_review: ({ issue, state }) =>
      `${issue} is “${KIND_WORDS.en.states[state]}”, so there is nothing to receive.`,
    made_meanwhile: ({ issue }) =>
      `${issue} changed while you were looking at it. Look at it again before you receive it.`,
    not_receiver: ({ issue }) => `Somebody else receives ${issue}.`,
    tried: () => "You have said already how that was. Take it back first.",
    not_made: ({ issue, state }) =>
      `${issue} is “${KIND_WORDS.en.states[state]}”: what was made is being changed again. There will be something new to try.`,
    no_try: ({ issue }) => `${issue} has other things to try now.`,
    no_receiver: "They cannot see this project (any more), so they cannot receive anything in it.",
    not_asked: ({ issue }) => `Somebody else decides what ${issue} asks.`,
    for_owner: "Only the owner can decide this one.",
    empty: "Pick a choice, or write your answer.",
    nothing_written: "Write something first.",
    too_long: `A comment can have ${MAX_ISSUE_COMMENT} characters at most.`,
    body_conflict: "Somebody changed the same place while you were writing, so nothing is saved yet.",
    no_box: "The description changed meanwhile. It stands here as it is now.",
    no_milestone: "There is no such milestone any more.",
    bad_issue: "Write the issue as its key, like HAR-12.",
  },
  ja: {
    settled: ({ issue, decided }) =>
      decided
        ? `${issue}には、もう${short(decided, (words) => `「${words}」と`)}答えています。`
        : `${issue}は、もう判断不要になっています。`,
    closed: ({ issue, state }) =>
      `${issue}は${KIND_WORDS.ja.states[state]}になっています。答えるなら、先に状態を戻してください。`,
    which_question: "そのあいだに、ほかの質問が増えました。読んでから答えてください。",
    question_changed: "読んでいるあいだに、質問が書き直されました。もう一度読んでから答えてください。",
    nothing_asked: "判断を待っているものは、もうありません。",
    gone_on: ({ issue }) => `${issue}は、そのあと動きがあったので元に戻せません。コメントで伝えてください。`,
    begun: ({ issue, state }) => `${issue}は、もう「${KIND_WORDS.ja.states[state]}」になっています。`,
    changed_since: ({ issue }) =>
      `読んでいるあいだに、${issue}の内容が変わりました。もう一度読んでから、レビュー済みにしてください。`,
    not_in_review: ({ issue, state }) =>
      `${issue}は、いま「${KIND_WORDS.ja.states[state]}」です。受け取るものはありません。`,
    made_meanwhile: ({ issue }) =>
      `見ているあいだに、${issue}が変わりました。もう一度確かめてから、受け取ってください。`,
    not_receiver: ({ issue }) => `${issue}を受け取るのは、ほかの人です。`,
    tried: () => "もう答えています。変えるときは、先に取り消してください。",
    not_made: ({ issue, state }) =>
      `${issue}は、いま「${KIND_WORDS.ja.states[state]}」です。作り直しているので、終わってから試してください。`,
    no_try: ({ issue }) => `${issue}の試すことは、そのあいだに変わりました。`,
    no_receiver: "その人は、このプロジェクトを見られません。ほかの人を選んでください。",
    not_asked: ({ issue }) => `${issue}の質問に答えるのは、ほかの人です。`,
    for_owner: "これを決められるのは、オーナーだけです。",
    empty: "答えを選ぶか、書いてください。",
    nothing_written: "何か書いてから送ってください。",
    too_long: `コメントは${MAX_ISSUE_COMMENT}文字までです。`,
    not_found: "見つかりません。もうないか、番号が違います。",
    not_owner: "判断できるのはオーナーだけです。",
    not_yours: "書き直せるのは、自分のコメントだけです。",
    read_only: "課題を変えられるのは、プロジェクトを編集できる人だけです。",
    busy: "ほかの変更と重なりました。もう一度試してください。",
    body_conflict: "書いているあいだに同じところが変わったので、まだ保存していません。",
    no_box: "そのあいだに説明が変わりました。ここにあるのは、いまの内容です。",
    no_milestone: "そのマイルストーンは、もうありません。",
    bad_issue: "課題は、HAR-12のように番号で書いてください。",
    bad_link: "課題を、その課題自身とつなぐことはできません。",
    bad_parent: "上位の課題は、同じプロジェクトの、この課題の内訳ではないものから選んでください。",
    too_many_labels: `ラベルは、1つの課題に${MAX_ISSUE_LABELS}個までです。`,
    bad_picture: "入れられる画像は、PNG、JPEG、WebP、GIFです。",
    too_large: `画像は、1枚${MAX_ISSUE_FILE_BYTES / 1048576}MBまでです。`,
    too_many: "1日に入れられる画像の数を超えました。続きは明日にするか、ページとして公開してください。",
  },
});

/** The beginning of an answer, as `quoted` has it; nothing where it has no words. */
function short(decided: string, quoted: (words: string) => string): string {
  const words = firstLine(decided, 60);
  return words && quoted(words);
}
