/**
 * Just enough of a browser to run the scripts of our pages in a test: the elements of the HTML they
 * are served with, messages between a page and its frame, and a clock that the test moves. No layout,
 * no styles, and only the selectors those scripts use.
 */
type Child = El | Txt;

class Txt {
  parentElement: El | null = null;
  data: string;
  constructor(data: string) {
    this.data = data;
  }
  get textContent(): string {
    return this.data;
  }
  get previousSibling(): Child | null {
    return siblingOf(this, -1);
  }
  replaceWith(...items: (Child | string)[]): void {
    replace(this, items);
  }
}

const siblingOf = (node: Child, step: number): Child | null => {
  const all = node.parentElement?.childNodes ?? [];
  return all[all.indexOf(node) + step] ?? null;
};
const replace = (node: Child, items: (Child | string)[]) => {
  const parent = node.parentElement!;
  parent.childNodes.splice(parent.childNodes.indexOf(node), 1, ...parent.adopt(items));
};

export class El {
  tag: string;
  attrs: Record<string, string>;
  parentElement: El | null = null;
  childNodes: Child[] = [];
  dataset: Record<string, string>;
  style: Record<string, string> = {};
  listeners: [string, (e: any) => void][] = [];
  value: string;
  checked: boolean;
  disabled: boolean;
  hidden: boolean;
  /** For the root of a page: the element that has the keys. */
  focused: El | null = null;
  /** For a frame: the window in it, which only takes messages and keeps where it was sent. */
  contentWindow?: { got: any[]; went: string[]; postMessage(data: any): void; location: { replace(url: string): void } };
  constructor(tag: string, attrs: Record<string, string> = {}) {
    this.tag = tag;
    this.attrs = attrs;
    const attr = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    this.dataset = new Proxy({} as Record<string, string>, {
      get: (_, name) => this.attrs[`data-${attr(String(name))}`],
      set: (_, name, v) => ((this.attrs[`data-${attr(String(name))}`] = String(v)), true),
    });
    this.value = attrs["value"] ?? "";
    this.checked = "checked" in attrs;
    this.disabled = "disabled" in attrs;
    this.hidden = "hidden" in attrs;
    if (tag === "iframe") {
      const got: any[] = [], went: string[] = [];
      this.contentWindow = { got, went, postMessage: (data) => got.push(data), location: { replace: (url) => went.push(url) } };
    }
  }
  adopt(items: (Child | string)[]): Child[] {
    return items.map((x) => {
      const node = typeof x === "string" ? new Txt(x) : x;
      node.parentElement = this;
      return node;
    });
  }
  get previousSibling(): Child | null {
    return siblingOf(this, -1);
  }
  get textContent(): string {
    return this.childNodes.map((n) => n.textContent).join("");
  }
  set textContent(text: string) {
    this.replaceChildren(text);
  }
  set innerHTML(html: string) {
    this.replaceChildren(...parse(html).childNodes);
  }
  get form(): El | null {
    return this.closest("form");
  }
  get defaultValue(): string {
    return this.attrs["value"] ?? "";
  }
  get className(): string {
    return this.attrs["class"] ?? "";
  }
  set className(value: string) {
    this.attrs["class"] = value;
  }
  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    const set = (list: string[]) => (this.className = [...new Set(list)].join(" "));
    return {
      contains: (n: string) => names().includes(n),
      add: (n: string) => set([...names(), n]),
      remove: (n: string) => set(names().filter((x) => x !== n)),
      toggle: (n: string, on = !names().includes(n)) => (set(on ? [...names(), n] : names().filter((x) => x !== n)), on),
    };
  }
  append(...items: (Child | string)[]): void {
    this.childNodes.push(...this.adopt(items));
  }
  replaceChildren(...items: (Child | string)[]): void {
    this.childNodes = this.adopt(items);
  }
  replaceWith(...items: (Child | string)[]): void {
    replace(this, items);
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  hasAttribute(name: string): boolean {
    return name in this.attrs;
  }
  addEventListener(type: string, fn: (e: any) => void): void {
    this.listeners.push([type, fn]);
  }
  /** Tells this element's listeners, and those above it, of an event on it. */
  fire(type: string, more: object = {}): void {
    for (let at: El | null = this; at; at = at.parentElement) for (const [t, fn] of [...at.listeners]) if (t === type) fn({ type, target: this, preventDefault() {}, ...more });
  }
  /** One of "a, b": each a tag, .class, [attr], [attr="value"] or all of them, with elements above it before a space. */
  matches(selector: string): boolean {
    return selector.split(",").some((one) => {
      const steps = one.trim().split(/\s+/);
      let at: El | null = this;
      if (!at.is(steps.pop()!)) return false;
      for (const step of steps.reverse()) {
        do at = at!.parentElement;
        while (at && !at.is(step));
        if (!at) return false;
      }
      return true;
    });
  }
  private is(step: string): boolean {
    const tag = /^[a-z0-9]+/i.exec(step)?.[0];
    if (tag && tag !== this.tag) return false;
    for (const [, name] of step.matchAll(/\.([\w-]+)/g)) if (!this.classList.contains(name!)) return false;
    for (const [, name, value] of step.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) if (!(name! in this.attrs) || (value !== undefined && this.attrs[name!] !== value)) return false;
    return true;
  }
  closest(selector: string): El | null {
    for (let at: El | null = this; at; at = at.parentElement) if (at.matches(selector)) return at;
    return null;
  }
  querySelectorAll(selector: string): El[] {
    return this.childNodes.flatMap((n) => (n instanceof El ? [...(n.matches(selector) ? [n] : []), ...n.querySelectorAll(selector)] : []));
  }
  querySelector(selector: string): El | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  scrollIntoView(): void {}
  /** The keys go to this element: the page's root keeps which one has them. */
  focus(): void {
    top(this).focused = this;
  }
  blur(): void {
    if (top(this).focused === this) top(this).focused = null;
  }
  contains(other: El | null): boolean {
    for (let at = other; at; at = at.parentElement) if (at === this) return true;
    return false;
  }
  after(): void {}
}

const top = (el: El): El => (el.parentElement ? top(el.parentElement) : el);

const VOID = new Set(["area", "br", "col", "hr", "img", "input", "link", "meta", "source", "wbr"]);
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"' };
const decode = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot));/gi, (_, hex, dec, name) => (name ? NAMED[name.toLowerCase()]! : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))));

/** The elements of well-formed HTML, in a root element of their own. */
export function parse(html: string): El {
  const root = new El("#root");
  let at = root, i = 0;
  while (i < html.length) {
    const rest = html.slice(i);
    const skip = /^<!--[\s\S]*?-->|^<!doctype[^>]*>/i.exec(rest);
    const end = skip ? null : /^<\/([a-z0-9]+)\s*>/i.exec(rest);
    const open = skip || end ? null : /^<([a-z0-9]+)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/i.exec(rest);
    if (end) {
      let el: El | null = at;
      while (el && el.tag !== end[1]!.toLowerCase()) el = el.parentElement;
      if (el?.parentElement) at = el.parentElement;
    } else if (open) {
      const attrs: Record<string, string> = {};
      for (const m of open[2]!.matchAll(/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[m[1]!.toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? "");
      const el = new El(open[1]!.toLowerCase(), attrs);
      at.append(el);
      // What is in a template is no part of the page, as in a browser: it is kept as text.
      if (el.tag === "script" || el.tag === "style" || el.tag === "template") {
        const stop = html.indexOf(`</${el.tag}>`, i + open[0].length);
        el.append(html.slice(i + open[0].length, stop));
        i = stop + el.tag.length + 3;
        continue;
      }
      if (!VOID.has(el.tag) && !open[3]) at = el;
    }
    const taken = (skip ?? end ?? open)?.[0].length;
    if (taken) {
      i += taken;
      continue;
    }
    const next = html.indexOf("<", i + 1);
    at.append(decode(html.slice(i, next < 0 ? html.length : next)));
    i = next < 0 ? html.length : next;
  }
  return root;
}

/** Both ends of a channel; as in a browser, what is sent waits until the other end listens. */
export class Channel {
  port1 = new Port();
  port2 = new Port();
  constructor() {
    this.port1.other = this.port2;
    this.port2.other = this.port1;
  }
}
export class Port {
  other!: Port;
  private waiting: any[] = [];
  private heard: ((e: { data: any }) => void) | null = null;
  set onmessage(fn: (e: { data: any }) => void) {
    this.heard = fn;
    for (const data of this.waiting.splice(0)) fn({ data });
  }
  postMessage(data: any): void {
    if (this.other.heard) this.other.heard({ data: structuredClone(data) });
    else this.other.waiting.push(structuredClone(data));
  }
  /** What came through, for a test that holds this end. */
  listen(): any[] {
    const got: any[] = [];
    this.onmessage = (e) => got.push(e.data);
    return got;
  }
}

export interface Tab {
  root: El;
  get(id: string): El;
  /** A message to this window from `source`. */
  message(data: unknown, source: unknown, ports?: Port[]): void;
  /** Moves the clock, runs what is due, and lets the requests it made come back. */
  tick(ms: number): Promise<void>;
  /** Runs a script in this window. */
  run(code: string): any;
  /** An event on the page itself (its document or window), as `El.fire` is one on an element. */
  fire(type: string, more?: object): void;
  /** A key pressed where the keys are: the page hears it on its way down, then the element that has them. Says whether the page took it. */
  key(key: string): boolean;
}

/** Opens a page and runs its inline scripts. */
export function openTab(html: string, url: string, fetch: (url: string, init?: RequestInit) => Promise<Response>, more: Record<string, unknown> = {}): Tab {
  const root = parse(html);
  const listeners: [string, (e: any) => void][] = [];
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  let now = 0, last = 0;
  const wait = (fn: () => void, ms = 0, every?: number) => (timers.set(++last, { at: now + ms, fn, every }), last);
  const listen = (type: string, fn: (e: any) => void) => void listeners.push([type, fn]);
  const get = (id: string) => root.querySelector(`[id="${id}"]`);
  const document = {
    title: "", hidden: false, visibilityState: "visible", body: root.querySelector("body"), head: root.querySelector("head"),
    getElementById: get,
    querySelector: (s: string) => root.querySelector(s),
    querySelectorAll: (s: string) => root.querySelectorAll(s),
    createElement: (tag: string) => Object.assign(new El(tag), tag === "canvas" ? { getContext: () => null } : {}),
    createTreeWalker: (from: El) => {
      const texts = (el: El): Txt[] => el.childNodes.flatMap((n) => (n instanceof Txt ? [n] : texts(n)));
      const all = texts(from);
      return { currentNode: null as Txt | null, nextNode() { return (this.currentNode = all.shift() ?? null) !== null; } };
    },
    addEventListener: listen,
    get activeElement() {
      return root.focused ?? root.querySelector("body");
    },
  };
  const store = new Map<string, string>();
  let asked = 0;
  const request = async (to: string, init?: RequestInit) => {
    asked++;
    try {
      const res = await fetch(to, init), body = await res.arrayBuffer();
      return new Response(body.byteLength ? body : null, res);
    } finally {
      asked--;
    }
  };
  const window: Record<string, unknown> = {
    document, fetch: request, addEventListener: listen,
    location: Object.assign(new URL(url), { reload() {} }),
    history: { state: null, replaceState() {} },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    navigator: { userAgent: "" }, performance: { getEntriesByType: () => [{ type: "navigate" }] },
    innerWidth: 1200, MessageChannel: Channel, NodeFilter: { SHOW_TEXT: 4 }, getComputedStyle: () => ({}),
    setTimeout: (fn: () => void, ms?: number) => wait(fn, ms), clearTimeout: (id: number) => timers.delete(id), setInterval: (fn: () => void, ms: number) => wait(fn, ms, ms),
  };
  window["window"] = window;
  window["parent"] = window;
  Object.assign(window, more);
  const run = (code: string) => new Function(...Object.keys(window), code)(...Object.values(window));
  // As long as a request is on its way, however slow the machine, and then for what its answer sets off.
  const settle = async () => { for (let k = 0; k < 20; k = asked ? 0 : k + 1) await new Promise<void>((ok) => setTimeout(ok, 0)); };
  for (const s of root.querySelectorAll("script")) if (s.textContent && !s.attrs["src"] && s.attrs["type"] !== "importmap") run(s.textContent);
  return {
    root,
    get: (id) => get(id) ?? (() => { throw new Error(`no #${id} in the page`); })(),
    message: (data, source, ports = []) => { for (const [type, fn] of [...listeners]) if (type === "message") fn({ type, data, source, ports }); },
    run,
    fire(type, more = {}) {
      for (const [t, fn] of [...listeners]) if (t === type) fn({ type, target: document.activeElement, preventDefault() {}, ...more });
    },
    key(key) {
      const event = { key, defaultPrevented: false, preventDefault: () => void (event.defaultPrevented = true) };
      this.fire("keydown", event);
      document.activeElement?.fire("keydown", event);
      return event.defaultPrevented;
    },
    async tick(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, t] = due;
        now = t.at;
        if (t.every) t.at += t.every; else timers.delete(id);
        t.fn();
        await settle();
      }
      now = until;
      await settle();
    },
  };
}
