/**
 * Where an issue is worked on just now: a conversation with an agent, in a program that shows such conversations (Agent
 * Deck). The program tells the site, and the issue then names the conversation, with the way into it.
 */

/** A conversation asks something that it cannot go on without, waits for the next word, works, or lies there. */
export const WORK_STATES = ["asking", "waiting", "working", "idle"] as const;
export type WorkState = (typeof WORK_STATES)[number];
/** Told instead of a state when a conversation is closed: the site forgets it. */
export const WORK_ENDED = "ended";

/** How a program names a conversation: what fits into an address as it is. */
export const WORK_SESSION = /^[A-Za-z0-9:._-]{1,200}$/;
/** And an agent: one word, as the names of agents and of their models are ("claude", "gpt-5.1"), in small letters. */
export const WORK_AGENT = /^[a-z0-9._-]{1,40}$/;
/** A conversation's name is one line of so many letters; what is longer is cut. */
export const MAX_WORK_NAME = 120;
/** So many conversations of one computer can be on issues at a time. */
export const MAX_WORK = 40;

const MAX_DECK = 200;
/** An address that leads somewhere else on every device but the computer itself. */
const ONLY_THERE = /^((.+\.)?localhost\.?|127(\.\d+){3}|\[::1?\]|\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]|0\.0\.0\.0)$/;

function readDeck(text: string): { origin: string } | { wrong: string } {
  const form = { wrong: "the address of a Deck is its origin and no more: https://deck.example.com" };
  if (text.length > MAX_DECK) return form;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return form;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return form;
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return form;
  // "https://deck.example.com?" has an empty search, and is no origin either.
  if (/[?#\\]/.test(text) || !url.hostname || url.origin === "null") return form;
  if (ONLY_THERE.test(url.hostname))
    return {
      wrong: `only this computer can open ${url.origin}: give the address under which your other devices reach the Deck, or none`,
    };
  return { origin: url.origin };
}

/**
 * The origin of a Deck, as its address says it: http or https, a host that other devices reach, and nothing after it.
 * Links into the Deck are made of what this returns, never of the text that was given. Undefined when it is no such
 * address.
 */
export function deckOrigin(text: string): string | undefined {
  const read = readDeck(text);
  return "origin" in read ? read.origin : undefined;
}

/** What is wrong with an address that deckOrigin() does not take. */
export function notADeck(text: string): string {
  const read = readDeck(text);
  return "wrong" in read ? read.wrong : "";
}
