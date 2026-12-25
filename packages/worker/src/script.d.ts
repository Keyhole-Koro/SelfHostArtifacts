/** A file that runs in the browser, as the text that the Worker serves. scripts/browser-scripts.mjs makes it. */
declare module "*?script" {
  const script: string;
  export default script;
}
