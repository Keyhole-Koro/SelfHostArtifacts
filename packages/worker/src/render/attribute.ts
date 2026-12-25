/** Words as the value of an attribute, for the pages of ours that are made as text. */
export const attribute = (words: string): string => words.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
