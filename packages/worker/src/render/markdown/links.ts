/** What the links of a text lead to: an address of the web, a mail address or a place on this site, and nothing else. */
import type { MarkdownOptions } from "../markdown.ts";
import { escapeHtml } from "./escape.ts";

/** How much a text may grow by the titles of what it names. */
const MAX_TITLES = 20_000;

export interface Target {
  href: string;
  /** A place on this site may be written without it: "/issues/HAR-1", "#goal". */
  url?: URL;
  onThisSite: boolean;
}

export interface Links {
  /** Undefined when a text may not link to that address. */
  target(address: string): Target | undefined;
  /** `label` is HTML. Without one the link says by itself where it leads. */
  link(target: Target, label?: string): string;
  /** The issue that a text names by its key, when there is one that the reader may see. */
  issue(key: string): string | undefined;
  /** Somebody whom the text names, if it has such a name at this place: its HTML, and how long that is in the text. */
  person(text: string, at: number): { html: string; length: number } | undefined;
  /** A picture that this site keeps for its issues. Undefined for any other: it would tell somebody else who reads it. */
  picture(address: string, words: string): string | undefined;
}

export function linksOf({ origins, issue, page, people = [] }: MarkdownOptions): Links {
  const [host, ...former] = origins.map((origin) => new URL(origin).host);
  let titles = MAX_TITLES; // how much they may still take

  function target(address: string): Target | undefined {
    const href = address.trim();
    if (!/^(?:https?:\/\/|mailto:)/i.test(href))
      return /^(?:\/(?![/\\])|#)[^\s\\]*$/.test(href) ? { href, onThisSite: true } : undefined;
    try {
      const url = new URL(href);
      // Where the site was before, the text still means this one: that leads to where it is now.
      if (former.includes(url.host)) {
        const now = new URL(origins[0] + url.pathname + url.search + url.hash);
        return { href: now.href, url: now, onThisSite: true };
      }
      return { href, url, onThisSite: url.host === host };
    } catch {
      return undefined;
    }
  }

  function issueLink(key: string): string | undefined {
    const found = issue?.(key);
    if (!found) return undefined;
    titles -= found.title.length;
    const title = titles > 0 ? ` title="${escapeHtml(found.title)}"` : "";
    return `<a class="issue-key${found.closed ? " closed" : ""}" href="/issues/${key}"${title}>${key}</a>`;
  }

  /** The title of the page of this site that a link leads to. */
  function pageTitle({ href, url, onThisSite }: Target): string | undefined {
    const [, id] = (onThisSite && /^\/a\/([0-9a-z]{16})\/?$/.exec(url?.pathname ?? href.replace(/[?#].*/s, ""))) || [];
    const title = id && page?.(id);
    if (!title) return undefined;
    titles -= title.length;
    return titles > 0 ? title : undefined;
  }

  function link(to: Target, label?: string): string {
    const { href, url, onThisSite } = to;
    const outside = onThisSite ? "" : ' target="_blank" rel="noopener noreferrer"';
    if (label !== undefined) return `<a href="${escapeHtml(href)}"${outside}>${label}</a>`;
    const [, key] = (onThisSite && ISSUE.exec(url ? url.pathname + url.hash : href)) || [];
    const named = key && issueLink(key);
    if (named) return named;
    const words = pageTitle(to) ?? (url && onGitHub(url)) ?? shortened(href);
    return `<a href="${escapeHtml(href)}"${outside} title="${escapeHtml(href)}">${escapeHtml(words)}</a>`;
  }

  // The longest first: "Sam Miller" is not Sam.
  const names = people.map((name) => `@${name}`).sort((a, b) => b.length - a.length);

  function person(text: string, at: number): { html: string; length: number } | undefined {
    const name = names.find((one) => text.startsWith(one, at));
    return name === undefined ? name : { html: `<b class="named">${escapeHtml(name)}</b>`, length: name.length };
  }

  function picture(address: string, words: string): string | undefined {
    const [, path] = PICTURE.exec(address) ?? [];
    if (!path || !target(address)?.onThisSite) return undefined;
    return `<a class="picture" href="${path}" target="_blank" rel="noopener"><img src="${path}" alt="${escapeHtml(words)}" loading="lazy"></a>`;
  }

  return { target, link, issue: issueLink, person, picture };
}

const ISSUE = /^\/issues\/([A-Z][A-Z0-9]{1,9}-\d{1,7})$/;
const PICTURE = /^(?:https?:\/\/[^/]+)?(\/issues\/files\/[0-9a-f]{64}\.(?:png|jpe?g|webp|gif))$/;

/** "Harbor#251" for a pull request or an issue on GitHub, "Harbor@1a2b3c4" for a commit. */
function onGitHub({ host, pathname }: URL): string | undefined {
  if (host !== "github.com") return undefined;
  const [, repository, number, commit] =
    /^\/[^/]+\/([^/]+)\/(?:(?:pull|issues)\/(\d+)|commit\/([0-9a-f]{7,40}))\/?$/.exec(pathname) ?? [];
  if (number) return `${repository}#${number}`;
  return commit && `${repository}@${commit.slice(0, 7)}`;
}

function shortened(href: string): string {
  const words = href.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  return words.length > 72 ? `${words.slice(0, 48)}…${words.slice(-20)}` : words;
}
