/** What the tests know of today's look. Everything else they find by its words, so this is what changes with the look. */

/** The screens that still look like that. One that is new has to do without the exceptions below. */
export const STILL_OLD = new Set([
  "All pages",
  "A project",
  "A label",
  "A search",
  "A search without an answer",
  "A page",
  "A page of HTML",
  "The comments",
  "An older version",
  "A comparison",
  "The editor",
  "The editor of HTML",
  "Issues",
  "The board",
  "A new issue",
  "An issue",
  "Notifications",
  "Activity",
  "A public page",
  "A secret",
]);

/** On a touch screen most buttons and fields are high enough for a finger today, but these have only 16 to 31 px. */
export const TOO_SMALL = [
  "a, summary, .tool", // links, folds, and the bar above a page
  ".comments button",
  "input[type=checkbox], input[type=radio]",
  "select[name=from], select[name=to]", // the versions to compare
].join();

/** The number on the bell above a page is white on light red in the dark. */
export const TOO_FAINT = ".bell-count";
