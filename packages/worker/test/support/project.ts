/** A project as an agent fills it and as people see it in their browsers. */
import type { FrontStep } from "@artifact/shared";
import {
  browserGet,
  browserPost,
  createDevice,
  publish,
  sessionCookie,
  signedFetch,
  signedJson,
  type TestDevice,
} from "./helpers.ts";

type Session = Awaited<ReturnType<typeof sessionCookie>>;
export let agent: TestDevice;
export let owner: Session;
export let guest: Session;

/** For beforeAll: an agent on a paired computer, and two people who are signed in. */
export async function begin(): Promise<void> {
  [agent, owner, guest] = [await createDevice("laptop"), await sessionCookie("root"), await sessionCookie("viewer")];
}

// --- What an agent does ---

export async function json(method: string, path: string, body: object): Promise<any> {
  const res = await signedJson(agent, method, path, body);
  const answer = (await res.json()) as any;
  if (!res.ok) throw new Error(JSON.stringify(answer));
  return answer;
}
/** Files an issue, and gives its key. */
export const issue = async (project: string, title: string, more: object = {}): Promise<string> =>
  (await json("POST", "/api/v1/issues", { project, title, ...more })).issue.key;
/** Publishes a page, and gives its id. With `null` it is in no project. */
export const page = async (project: string | null, title: string, more: object = {}): Promise<string> =>
  (
    await publish(
      agent,
      { "index.html": `<h1>${title}</h1>` },
      { ...(project !== null && { project }), title, ...more },
    )
  ).body.id;
/** Changes the front. With `asked` it counts at once, without it is an idea. */
export const change = (project: string, base: number, steps: FrontStep[], more: object = {}) =>
  json("POST", "/api/v1/fronts", { project, base, steps, what: "Changes the front", why: "It helps", ...more });
export const front = async (project: string) =>
  (await signedFetch(agent, "GET", `/api/v1/fronts?project=${project}`)).json() as any;

// --- What people do ---

export async function see(path: string, who = owner, headers: Record<string, string> = {}) {
  const res = await browserGet(encodeURI(path), who.cookie, headers);
  return { status: res.status, to: res.headers.get("location"), html: await res.text() };
}
/** Sends a form, and gives where it leads: `to` as one reads it, `location` as the browser follows it. */
export async function send(
  path: string,
  form: Record<string, string> = {},
  who = owner,
  headers: Record<string, string> = {},
) {
  const res = await browserPost(encodeURI(path), who.cookie, { csrf: who.csrf, ...form }, undefined, headers);
  const location = res.headers.get("location") ?? "";
  return { status: res.status, to: decodeURIComponent(location), location, text: await res.text() };
}

/** What the address says to the owner when they have done something: did("changed.12"). */
export const did = (what: string): string => `did=${owner.tag}.${what}`;
/** What the form that leads to `path` sends along by itself. */
export const hiddenIn = (html: string, path: string): Record<string, string> => {
  const [form] = html.split(`action="${path}"`)[1]!.split("</form>");
  const fields = form!.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g);
  return Object.fromEntries([...fields].map(([, name, value]) => [name, value!.replaceAll("&amp;", "&")]));
};

// --- What they read ---

/** What stands in a region. */
export const read = (html: string, region: string): string => wordsOf(partOf(html, `data-region="${region}"`));
/** What follows a mark, up to the next region, without what stands in the centre only while a pane is not there. */
export const partOf = (html: string, mark: string): string =>
  withoutBelow(html.split(mark)[1]?.split(/data-region=|class="shade"/)[0] ?? "");
/** What the centre has of the panes in a narrow window, or "of-left" while the left one is not there: one part after the other. */
export const below = (html: string, which = "below"): string[] =>
  html
    .split(`<div class="${which}">`)
    .slice(1)
    .map((part) => part.slice(0, endOfDiv(part)));
const withoutBelow = (html: string): string =>
  html
    .split(/<div class="(?:below|of-left)">/)
    .map((part, i) => (i ? part.slice(endOfDiv(part)) : part))
    .join("");
/** Where a div ends in what follows its opening tag. */
function endOfDiv(html: string): number {
  let open = 1;
  for (const { 0: tag, index } of html.matchAll(/<\/?div\b/g)) {
    open += tag === "<div" ? 1 : -1;
    if (!open) return index;
  }
  return html.length;
}
export const wordsOf = (html: string): string =>
  html
    .replace(/^[^>]*>/, "")
    .replace(/<(svg|textarea|pre)[\s\S]*?<\/\1>/g, "")
    .replace(/<(\w+)(?: [^>]*)? hidden[ >][\s\S]*?<\/\1>/g, "") // which only a script brings up
    .replace(/<[^>]*(>|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
/** Where the link leads whose words begin with these. */
export const linkTo = (html: string, words: string): string | undefined =>
  [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)]
    .find(([, , inner]) => wordsOf(`>${inner}`).startsWith(words))?.[1]
    ?.replaceAll("&amp;", "&");
/** The chips above a list; those that are picked in brackets. */
export const chips = (html: string): string[] =>
  [...html.matchAll(/<a class="chip[^"]*"([^>]*)>([\s\S]*?)<\/a>/g)].map(([, about, inner]) =>
    about!.includes("aria-current") ? `[${wordsOf(`>${inner}`)}]` : wordsOf(`>${inner}`),
  );
/** A full list: its headings, and the titles of its rows. */
export const listed = (html: string): string[] =>
  [
    ...(html.split('data-block="all"')[1] ?? "").matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>|<span class="w"[^>]*>([^<]*)</g),
  ].map(([, heading, title]) => (heading === undefined ? title! : `# ${wordsOf(`>${heading}`)}`));
/** The places in the bar of a phone. */
export const dock = (html: string): string[] =>
  [...(html.split('class="dock"')[1] ?? "").split("</nav>")[0]!.matchAll(/<a [^>]*>([\s\S]*?)<\/a>/g)].map(
    ([, inner]) => wordsOf(`>${inner}`),
  );
/** The blocks of a region by their ids. */
export const blocks = (html: string, region: string): string[] =>
  [...partOf(html, `data-region="${region}"`).matchAll(/data-block="([^"]+)"/g)].map(([, id]) => id!);
