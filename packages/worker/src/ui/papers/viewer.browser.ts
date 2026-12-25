/** The part of the viewer that the papers share with the page, and what is open there. */
import { find } from "../dom.browser.ts";
import type { Rect } from "./engine.ts";
import { Papers } from "./state.ts";

export const area = find("#frame-area");
/** On a narrow screen papers do not lie beside each other: each of them covers the screen. */
export const narrow = window.matchMedia("(max-width: 720px)");

const { id = "", version, base = "", title = "" } = area.dataset;
export const papers = new Papers(title, { id, version: Number(version), base });

/** Gives an element its place and its size. */
export function put({ style }: HTMLElement, { x, y, w, h }: Rect): void {
  style.left = `${x}px`;
  style.top = `${y}px`;
  style.width = `${w}px`;
  style.height = `${h}px`;
}
