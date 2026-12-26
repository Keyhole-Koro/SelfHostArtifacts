/** What a file is written in, for its colours and its indents. */
import { cssLanguage } from "@codemirror/lang-css";
import { htmlLanguage } from "@codemirror/lang-html";
import { javascriptLanguage } from "@codemirror/lang-javascript";
import { jsonLanguage } from "@codemirror/lang-json";
import { xmlLanguage } from "@codemirror/lang-xml";
import { indentUnit, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { tagHighlighter, tags } from "@lezer/highlight";

const LANGUAGES: readonly [RegExp, Extension][] = [
  [/\.html?$/i, htmlLanguage],
  [/\.css$/i, cssLanguage],
  [/\.m?js$/i, javascriptLanguage],
  [/\.json$/i, jsonLanguage],
  [/\.(svg|xml)$/i, xmlLanguage],
];

/** What a word is for. Its colour stands in code.css. */
const WORDS = tagHighlighter([
  { tag: [tags.keyword, tags.typeName, tags.className, tags.labelName], class: "code-name" },
  { tag: [tags.string, tags.regexp, tags.url], class: "code-text" },
  { tag: [tags.literal, tags.unit, tags.atom, tags.bool, tags.null, tags.color], class: "code-value" },
  { tag: [tags.comment, tags.meta, tags.punctuation], class: "code-aside" },
]);

export const lookOf = (path: string, text: string): Extension => [
  LANGUAGES.find(([ending]) => ending.test(path))?.[1] ?? [],
  syntaxHighlighting(WORDS),
  indentUnit.of(indentIn(text)),
];

/** A text goes on being indented as its first line that is. */
export const indentIn = (text: string): string => /^(?:\t| {2}| {4}| {8})(?=\S)/m.exec(text)?.[0] ?? "  ";
