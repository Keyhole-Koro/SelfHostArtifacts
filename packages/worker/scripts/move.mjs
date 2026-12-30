// What is special about a site that moves to another hostname. Used by deploy.mjs and, in GitHub Actions, by check-move.mjs.
//
// One deploy that swaps the names would let every old address lead to a host that does not answer yet: Cloudflare makes its
// certificate only once the deploy has named it, and that can fail. So the new host leads to the old one first, which
// changes nothing for anybody, and only when it is seen to do that do the two change places.
import { hostsIn } from "./config.mjs";

/** How long it is waited for: a certificate takes a minute as a rule. */
const [WAIT_MS, PAUSE_MS] = [5 * 60_000, 5000];

/** What `host` answers. Undefined: no such name, no certificate, no answer. */
const askAt = (host, path) =>
  fetch(`https://${host}${path}`, { redirect: "manual", signal: AbortSignal.timeout(10_000) }).catch(() => undefined);

/** Where the site is that has given this answer to /health at `host`: there, or where it leads. Undefined: it is no site. */
async function placeIn(answer, host) {
  if (answer?.status === 200) return (await answer.text().catch(() => "")) === "ok" ? host : undefined;
  return /^https:\/\/([^/]+)\/health$/.exec(answer?.headers.get("location") ?? "")?.[1];
}

/** The host at which the site is that answers at `host`. Undefined: none answers. */
export const standsAt = async (host) => placeIn(await askAt(host, "/health"), host);

/**
 * The other hosts of the site that is at `host`, as it names them itself with every answer of its API, also a refusal.
 * The site that is there may be from the days when this was called Rolltop, and be about to get its new name.
 */
async function othersOf(host) {
  const answer = await askAt(host, "/api/v1/artifacts");
  const named = answer?.headers.get("x-codesk-hosts") ?? answer?.headers.get("x-rolltop-hosts") ?? "";
  return answer && hostsIn(named).filter((name) => name !== host);
}

/** Waits until `host` leads to `present`. False: it did not in all that time. */
export async function comesToLeadTo(present, host) {
  for (const until = Date.now() + WAIT_MS; Date.now() < until; ) {
    await new Promise((goOn) => setTimeout(goOn, PAUSE_MS));
    if ((await standsAt(host)) === present) return true;
  }
  return false;
}

const BY_HAND = "A site is moved from a terminal: pnpm run deploy.";
const formerIs = (hosts) => (hosts.length ? `set FORMER_HOSTS to ${hosts.join(", ")}` : "delete FORMER_HOSTS");

/**
 * Why a deploy with these settings must not go on, if that is so: it has nobody to ask, and changes no address of the site.
 * `hasPeople` says whether the site's database has any, for when nothing on the internet tells where the site is.
 */
export async function wrongMove(host, formerHosts, hasPeople) {
  const former = hostsIn(formerHosts);
  const answer = await askAt(host, "/health");
  const now = await placeIn(answer, host);
  if (now && now !== host) {
    const others = (await othersOf(now)) ?? [host, ...former.filter((name) => name !== now)];
    return `The site is at ${now} now, and this would move it to ${host}. If it has moved, set APP_HOST to ${now} and ${formerIs(others)} in the variables of this repository. If it is to be at ${host}, move it from a terminal: pnpm run deploy.`;
  }
  if (now) {
    const others = await othersOf(host);
    if (!others) return `The site at ${host} did not say which addresses it has. Run this again.`;
    const [ends] = others.filter((name) => !former.includes(name));
    if (ends)
      return `${ends} leads to the site as well, and would end with this deploy. If the site was there before, ${formerIs(others)} in the variables of this repository. If it is about to move there, finish that from a terminal first: pnpm run deploy. If it is to end: pnpm run deploy --give-up ${ends}.`;
    const [comes] = former.filter((name) => !others.includes(name));
    if (comes)
      return `${comes} is no address of the site, and would become one with this deploy. In the variables of this repository, ${formerIs(others)}. ${BY_HAND}`;
    return undefined;
  }
  for (const name of former) {
    const at = await standsAt(name);
    if (at && at !== host)
      return `The site is at ${at}, and nothing answers at ${host}, where every old address would lead with this deploy. ${BY_HAND}`;
  }
  // One that is there and fails may be mended by this deploy.
  if (answer?.status !== 500 && hasPeople())
    return `Nothing answers at ${host}, but the site's database is not empty: the site is at another address, which would end with this deploy, or cannot be reached. ${BY_HAND}`;
  return undefined;
}

const people = (n) =>
  n === 0 ? "everybody has another" : n === 1 ? "1 person has no other" : `${n} people have no other`;

/**
 * Asks whether an address is to be given up, and says what ends with it. `count` gives the number of people who have a passkey,
 * but none for one of the hosts that stay; undefined when nobody is to be asked for it.
 */
export async function givesUp(yesOrNo, host, count) {
  const n = count?.();
  console.log(`
Links to ${host} end, computers paired with it have to be pointed to the other address by hand, GitHub's webhooks
to it fail, and passkeys made there do not work any more${n === undefined ? "" : `: ${people(n)}`}.
If you are locked out yourself, pnpm run deploy --owner-link prints a link that lets you in.`);
  return yesOrNo(`Really give up ${host}?`, "no");
}

/** Says what a move means, and asks whether the old address is to go on leading to the new one. */
export async function asksToLeadOn(yesOrNo, from, to, count) {
  console.log(`
The site moves from ${from} to ${to}.
  Pages, issues and secrets stay. People sign in once more, as a browser's session belongs to one address.
  As long as ${from} leads here, links to it, passkeys made there and computers paired with it go on working.`);
  if (await yesOrNo(`Should ${from} go on leading here?`, "yes")) return true;
  if (await givesUp(yesOrNo, from, count)) return false;
  console.log(`${from} goes on leading here.`);
  return true;
}
