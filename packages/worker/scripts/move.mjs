// What is special about a site that moves to another hostname. Used by deploy.mjs and, in GitHub Actions, by check-move.mjs.
//
// One deploy that swaps the names would let every old address lead to a host that does not answer yet: Cloudflare makes its
// certificate only once the deploy has named it, and that can fail. So the new host leads to the old one first, which
// changes nothing for anybody, and only when it is seen to do that do the two change places.
import { hostsIn } from "./config.mjs";

/** How long it is waited for: a certificate takes a minute as a rule. */
const [TRIES, PAUSE_MS] = [60, 5000];

/** The host at which the site is that answers at `host`: that one, or the one it leads to. Undefined: no site answers. */
export async function standsAt(host) {
  try {
    const answer = await fetch(`https://${host}/health`, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
    if (answer.status === 200) return (await answer.text()) === "ok" ? host : undefined;
    return /^https:\/\/([^/]+)\/health$/.exec(answer.headers.get("location") ?? "")?.[1];
  } catch {
    return undefined; // no such name, no certificate, no answer
  }
}

/** Waits until `host` leads to `present`. False: it did not in all that time. */
export async function comesToLeadTo(present, host) {
  for (let i = 0; i < TRIES; i++) {
    await new Promise((goOn) => setTimeout(goOn, PAUSE_MS));
    if ((await standsAt(host)) === present) return true;
  }
  return false;
}

/** Why a deploy that puts the site at `host` must not go on, if that is so. It has nobody to ask, and makes no move by itself. */
export async function wrongMove(host, formerHosts) {
  const former = hostsIn(formerHosts);
  const now = await standsAt(host);
  if (now && now !== host && !former.includes(now))
    return `The site is at ${now} now, and this would take it back to ${host}. In the variables of this repository, set APP_HOST to ${now} and FORMER_HOSTS to ${[host, ...former].join(", ")}. If it is to go back, name ${now} in FORMER_HOSTS.`;
  if (now) return undefined;
  for (const old of former)
    if ((await standsAt(old)) === old)
      return `${host} does not lead to ${old} yet, and with this deploy every old address would lead to a host that does not answer. Move the site from a terminal: pnpm run deploy.`;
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
Then links to ${host} end, computers paired with it have to be pointed to the other address by hand, GitHub's webhooks
to it fail, and passkeys made there do not work any more${n === undefined ? "" : `: ${people(n)}`}. For yourself: pnpm run deploy --owner-link`);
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
