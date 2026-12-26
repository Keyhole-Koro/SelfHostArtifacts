/**
 * An address of ours to go on to, with the part of the screen that the address of this one names, unless it names one
 * itself. A browser never tells the site what stands after "#": whoever is sent another way first, to sign in, would end at
 * the top of the screen instead of at the heading or the comment that their link was for.
 */
export function withPart(next: string): URL {
  const to = new URL(next, location.href);
  if (!to.hash) to.hash = location.hash;
  return to;
}
