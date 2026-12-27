import type { WorkState } from "@rolltop/shared";
import { type Html, html } from "../ui/html.ts";
import { inLanguages } from "../ui/lang.ts";

/** What only who hears the screen is told: a dot says it to the others. */
const heard = (text: string): Html => html`<span class="unseen">${text}</span>`;

/**
 * What is said of the conversations that work on an issue (work-marks.ts). None of it uses the words of an issue that
 * waits for its reader ("Waiting for you", "Your turn", 判断待ち): a conversation that asks is not the issue asking.
 */
export const WORK_WORDS = inLanguages({
  en: {
    /** In a row, of one conversation: where it is, and what it does there if that needs the reader. */
    mark: {
      asking: (computer: string): Html => html`${computer} asks`,
      waiting: (computer: string): Html => html`${computer} awaits your reply`,
      working: (computer: string): Html => html`${heard("Working on ")}${computer}`,
      idle: (computer: string): Html => html`${heard("Idle on ")}${computer}`,
    } satisfies Record<WorkState, (computer: string) => Html>,
    /** Nothing was heard of it for long: nobody knows how it stands. `since` is the time. */
    silent: (computer: string, since: Html): Html => html`${computer} · no word since ${since}`,
    more: (n: number): Html => html`+${n}${heard(" more")}`,
    /** The same in a sentence, for whoever points at a mark that stands for several. */
    says: {
      asking: (computer: string) => `${computer} asks`,
      waiting: (computer: string) => `${computer} awaits your reply`,
      working: (computer: string) => `Working on ${computer}`,
      idle: (computer: string) => `Idle on ${computer}`,
    } satisfies Record<WorkState, (computer: string) => string>,
    saysSilent: (computer: string) => `No word from ${computer}`,

    // On the issue
    heading: "Conversations at work",
    /** A conversation that has no name. */
    unnamed: (computer: string) => `Conversation on ${computer}`,
    state: { asking: "Asks", waiting: "Awaits your reply", working: "Working", idle: "Idle" } satisfies Record<
      WorkState,
      string
    >,
    since: (state: string, at: Html): Html => html`${state} since ${at}`,
    silentSince: (at: Html): Html => html`No word since ${at}`,
    opens: "Opens in Agent Deck",
    start: "Start in Agent Deck",
    another: "Start another in Agent Deck",
    /** Where it begins, when more than one computer has a Deck. */
    where: "On which computer?",
  },
  ja: {
    mark: {
      asking: (computer) => html`${computer} が質問中`,
      waiting: (computer) => html`${computer} が返事待ち`,
      working: (computer) => html`${computer}${heard(" で作業中")}`,
      idle: (computer) => html`${computer}${heard(" に置いたまま")}`,
    },
    silent: (computer, since) => html`${computer} · ${since}から知らせがない`,
    more: (n) => html`+${n}${heard("件")}`,
    says: {
      asking: (computer) => `${computer} が質問中`,
      waiting: (computer) => `${computer} が返事待ち`,
      working: (computer) => `${computer} で作業中`,
      idle: (computer) => `${computer} に置いたまま`,
    },
    saysSilent: (computer) => `${computer} から知らせがない`,

    heading: "作業中の会話",
    unnamed: (computer) => `${computer} の会話`,
    state: { asking: "質問中", waiting: "返事待ち", working: "作業中", idle: "置いたまま" },
    since: (state, at) => html`${state} · ${at}から`,
    silentSince: (at) => html`${at}から知らせがない`,
    opens: "Agent Deck で開く",
    start: "Agent Deck で始める",
    another: "Agent Deck でもう1つ始める",
    where: "どのパソコンで？",
  },
});
