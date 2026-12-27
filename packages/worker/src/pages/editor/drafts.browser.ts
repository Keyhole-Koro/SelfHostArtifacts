/**
 * What somebody has written in a page and not saved yet. This browser keeps it under a name that has who wrote it and
 * where (pages/screens/page-shown.ts), until it is saved or dropped, and for 30 days at most.
 */
import type { Place } from "../../render/preview/pressed.ts";
import { keep, kept } from "../../ui/kept.browser.ts";

export interface Draft<Body extends object = object> {
  /** The version of the page that it goes back to. */
  base: number;
  /** When it was written. */
  at: number;
  /** Only what is new: another title, or what the site takes for the text (pages/editing.ts). */
  title?: string;
  body?: Body;
  /** Where they were in it when they wrote last: whoever goes on, goes on there. */
  place?: Place;
}

/** With this all their names begin. */
const PREFIX = "write:";
const LASTS = 30 * 864e5;

/** Those for which the browser has no room, or that it may not keep. They last as long as this window. */
const inWindow = new Map<string, Draft>();

export function keepDraft(name: string, draft: Draft): void {
  const text = JSON.stringify(draft);
  keep(name, text);
  if (kept(name) === text) inWindow.delete(name);
  else inWindow.set(name, draft);
}

export function dropDraft(name: string): void {
  keep(name);
  inWindow.delete(name);
}

/** Says to the screen that is there now that something is kept no more, or kept again. */
export const DRAFTS = "drafts";
export const tellDrafts = (): boolean => document.dispatchEvent(new Event(DRAFTS));

export function draftAt<Body extends object>(name: string): Draft<Body> | undefined {
  const draft = inWindow.get(name) ?? readIn(kept(name));
  if (draft && draft.at > Date.now() - LASTS) return draft as Draft<Body>;
  dropDraft(name);
  return undefined;
}

function readIn(text: string | null): Draft | undefined {
  try {
    return JSON.parse(text ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

/** The names of all that are kept. What is too old goes at the same time. */
export function allDrafts(): string[] {
  let names: string[] = [];
  try {
    names = Object.keys(localStorage).filter((name) => name.startsWith(PREFIX));
  } catch {
    // Nothing can be kept here.
  }
  return [...new Set([...names, ...inWindow.keys()])].filter((name) => draftAt(name));
}
