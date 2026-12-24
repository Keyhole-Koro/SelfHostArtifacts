import { session, signedJson } from "../client.ts";
import { ArtifactError } from "../error.ts";
import { command } from "../operation.ts";
import { BROWSER_OPTIONS, openBrowser } from "./browser.ts";

/**
 * A single-use link that creates a view-only browser session as the person who approved this
 * computer, then shows `url` or the list of artifacts.
 */
async function loginLink(url?: string): Promise<string> {
  const s = session();
  let next = "/";
  if (url) {
    const target = new URL(url, s.origin);
    if (target.host !== new URL(s.origin).host) throw new ArtifactError(`Not a page of ${s.origin}: ${url}`, "bad_url");
    next = target.pathname + target.search;
  }
  const { url: link } = await signedJson<{ url: string }>(s, "POST", "/api/v1/login-links", { next });
  return link;
}

export const open = command({
  name: "open",
  help: "  artifact open [url]               Open a view-only browser session with this computer's key",
  words: [0, 1],
  options: BROWSER_OPTIONS,
  run: async ({ words: [page], options }) => {
    const url = await loginLink(page);
    openBrowser(url, options);
    return { url };
  },
  text: ({ url }) => `Opening ${url}\n(works once, for two minutes)`,
});
