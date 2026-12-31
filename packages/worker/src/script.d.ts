// What the browser loads, as the text that the Worker serves. scripts/browser-scripts.mjs makes it.

/** A script, `<name>.browser.ts`. */
declare module "*?script" {
  const script: string;
  export default script;
}

/** A stylesheet, with all that it imports. */
declare module "*?style" {
  const style: string;
  export default style;
}

/** A picture, as its bytes. */
declare module "*?picture" {
  const picture: Uint8Array<ArrayBuffer>;
  export default picture;
}
