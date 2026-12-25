/**
 * Makes an element like another one by changing only what differs. What stays the same is not touched: it keeps its place
 * in a list that is scrolled, what somebody typed, the focus, and a frame with its page.
 */
export function morph(from: Element, to: Element): void {
  if (from.isEqualNode(to)) return;
  attributes(from, to);
  if (!isSameTitle(from, to)) children(from, to);
}

/** Ours may have marks of ui/phrases.browser.ts in it, of which the server knows nothing. */
const isSameTitle = (from: Element, to: Element) => from.classList.contains("w") && from.textContent === to.textContent;

function attributes(from: Element, to: Element): void {
  for (const { name } of [...from.attributes])
    if (!to.hasAttribute(name) && !isTheirs(from, name)) from.removeAttribute(name);
  for (const { name, value } of to.attributes) {
    if (from.getAttribute(name) === value || isTheirs(from, name)) continue;
    from.setAttribute(name, value);
    // What somebody has written in a field stands there whatever its attribute says.
    if (name === "value" && from instanceof HTMLInputElement && from !== document.activeElement) from.value = value;
  }
}

/** Whether something is folded open is the reader's business. */
const isTheirs = (element: Element, name: string) => name === "open" && element instanceof HTMLDetailsElement;

function children(from: Element, to: Element): void {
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

/** What tells an element from its siblings: the region or the block that it is, the row, or an id. */
function keyOf(node: Node): string {
  if (!(node instanceof Element)) return "";
  const { region, block, key } = (node as HTMLElement).dataset;
  const name = node.id || region || block || key || (node.classList.contains("row") && node.getAttribute("href"));
  return name ? `${node.nodeName} ${name}` : "";
}
