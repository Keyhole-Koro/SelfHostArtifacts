/**
 * A field of the browser knows only one sign for the end of a line. A text in which every line ends with two, as on Windows,
 * gets them back when it is saved, so that nothing in it is changed that nobody has touched.
 */
export const hasWideEnds = (text: string): boolean => text.includes("\r\n") && !/(?<!\r)\n/.test(text);

export const withWideEnds = (text: string): string => text.replaceAll("\n", "\r\n");
