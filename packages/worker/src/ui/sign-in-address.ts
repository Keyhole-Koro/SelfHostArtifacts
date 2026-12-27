/**
 * The addresses at which somebody is asked to sign in, for the site and for the scripts of its pages.
 *
 * A reader of a public page may have no account. When a link of that page leads on into the site, the script of the page
 * sends them to `leavingPublic`. That leads on to the screen for signing in with `from`, which then says that this is not
 * public: the same whatever the link leads to. Whoever is signed in is led on to the page from there.
 */
export const FROM_PUBLIC = "public";

/** `next` is where the screen leads on to: a path on this site. */
export const signInAddress = (next: string, from?: typeof FROM_PUBLIC): string =>
  `/auth/login?next=${encodeURIComponent(next)}${from ? `&from=${from}` : ""}`;

export const leavingPublic = (next: string): string => `/auth/from-public?next=${encodeURIComponent(next)}`;

/**
 * What the site shows to whoever has the address, signed in or not: a public link, a secret, an invitation, and the
 * screens for signing in, of which `leavingPublic` is one. A link to these out of a public page is followed as it is.
 */
export const isOpenToAll = (path: string): boolean => /^\/(?:s|secret|invite|auth)\//.test(path);
