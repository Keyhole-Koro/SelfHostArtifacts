/**
 * Makes an element like another one by changing only what differs. What stays the same is not touched: it keeps its place
 * in a list that is scrolled, what somebody typed, the focus, and a frame with its page.
 */
export function morph(from: Element, to: Element): void {
  if (from.isEqualNode(to) || isSameDiagram(from, to)) return;
  attributes(from, to);
  if (from.hasAttribute("data-own")) return; // What is in it, a script has put there: the frame with a page.
  if (from instanceof HTMLTextAreaElement) text(from, to as HTMLTextAreaElement);
  else if (!isSameTitle(from, to)) children(from, to);
}

/** Ours is drawn (ui/diagrams.browser.ts), and the server writes its code. */
const isSameDiagram = (from: Element, to: Element) =>
  from.hasAttribute("data-diagram") &&
  from.getAttribute("data-lang") === to.getAttribute("data-lang") &&
  from.textContent === to.textContent;

/** Ours may have marks of ui/phrases.browser.ts in it, of which the server knows nothing. */
const isSameTitle = (from: Element, to: Element) => from.classList.contains("w") && from.textContent === to.textContent;

function attributes(from: Element, to: Element): void {
  for (const { name } of [...from.attributes])
    if (!to.hasAttribute(name) && !isOurs(from, name)) from.removeAttribute(name);
  for (const { name, value } of to.attributes) {
    if (from.getAttribute(name) === value || isOurs(from, name)) continue;
    from.setAttribute(name, value);
    // What somebody has written in a field stands there whatever its attribute says.
    if (name === "value" && from instanceof HTMLInputElement && from !== document.activeElement) from.value = value;
  }
}

/** What the server has written in a field stands there as long as the reader has written nothing in it. */
function text(from: HTMLTextAreaElement, { defaultValue }: HTMLTextAreaElement): void {
  if (from.defaultValue === defaultValue) return;
  // Beside a text that somebody writes stands the one from which they began: with a newer one there, the site would take
  // what others have written meanwhile for something that they have taken out.
  const written = from.name === "base" ? (from.form!.elements.namedItem("body") as HTMLTextAreaElement) : from;
  const isTheirs = written.value && written.value !== written.defaultValue;
  const stays = isTheirs ? from.value : defaultValue;
  from.defaultValue = defaultValue;
  // The value of a field in which nobody has written follows by itself, also where it should not.
  if (from.value !== stays) from.value = stays;
}

/** Only this page knows that a form is on its way, where the focus is, and what its reader has folded open. */
const isOurs = (element: Element, name: string) =>
  name === "aria-busy" || name === "tabindex" || (name === "open" && element instanceof HTMLDetailsElement);

/** What a script of the frame has put into a form, of which the server knows nothing: it stays, behind the others. */
const OURS = ":scope > [data-ours]";

function children(from: Element, to: Element): void {
  const ours = from instanceof HTMLFormElement ? [...from.querySelectorAll<HTMLElement>(OURS)] : [];
  const had = ours.find((one) => one.contains(document.activeElement)) && (document.activeElement as HTMLElement);
  for (const one of ours) one.remove();
  siblings(from, to);
  from.append(...ours);
  if (had) had.focus({ preventScroll: true });
}

function siblings(from: Element, to: Element): void {
  const old = new Map<string, Element>();
  for (const child of from.children) {
    const key = keyOf(child);
    if (key && !old.has(key)) old.set(key, child);
  }
  const wanted = new Set([...to.children].map(keyOf));
  let at: ChildNode | null = from.firstChild;
  for (const next of [...to.childNodes]) {
    // What will not be there any more must not stand in the way of what is only further down.
    while (at instanceof Element && keyOf(at) && !wanted.has(keyOf(at))) at = removed(at);
    const key = next instanceof Element ? keyOf(next) : "";
    const same = key ? old.get(key) : at && !keyOf(at) && isLike(at, next) ? at : undefined;
    // What has no key gives way to what has one, which stays in its place: a frame that is moved loads anew.
    if (key && same) while (at && at !== same && !keyOf(at)) at = removed(at);
    if (!same) {
      from.insertBefore(document.importNode(next, true), at);
      continue;
    }
    if (same === at) at = at.nextSibling;
    else from.insertBefore(same, at);
    if (same instanceof Element) morph(same, next as Element);
    else if (same.nodeValue !== next.nodeValue) same.nodeValue = next.nodeValue;
  }
  while (at) at = removed(at);
}

function removed(node: ChildNode): ChildNode | null {
  const next = node.nextSibling;
  node.remove();
  return next;
}

const isLike = (one: Node, other: Node): boolean => one.nodeType === other.nodeType && one.nodeName === other.nodeName;

/**
 * What tells an element from its siblings: the region or the block that it is, the row, or an id; and what it is about, for
 * a pane with another issue in it is another pane.
 */
function keyOf(node: Node): string {
  if (!(node instanceof Element)) return "";
  const { region, block, key, about = "" } = (node as HTMLElement).dataset;
  const name = node.id || region || block || key || (node.classList.contains("row") && node.getAttribute("href"));
  return name ? `${node.nodeName} ${name} ${about}` : "";
}
