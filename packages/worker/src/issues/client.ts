import { ISSUE_STATES, STATE_NAMES } from "@artifact/shared";

/**
 * The script of the issues' pages, served at /assets/issues.js. The pages work without it (every change is a
 * plain form); with it
 * - forms (data-send) are sent in place, and the parts of the page (data-part) that changed are replaced;
 * - what others change arrives by itself: a cheap question every half minute, while the page is looked at;
 * - what is being written is kept on this device until it is sent (data-draft);
 * - pictures can be pasted, dropped or picked, and a text can be previewed;
 * - a state is changed from a list's icon, or by dragging a card on the board.
 * A part that somebody is writing in is left alone until they are done. What they picked or wrote in answer to a
 * question is kept with that question, so it never stands under another one.
 */
export const ISSUES_JS = String.raw`(() => {
  const STATES = ${JSON.stringify(ISSUE_STATES.map((s) => [s, STATE_NAMES[s]]))};
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const element = (t) => (t instanceof Element ? t : t && t.parentElement) || document.body;
  const csrf = $("meta[name=csrf]") ? $("meta[name=csrf]").content : "";
  const store = {
    get(k) { try { return localStorage.getItem("issues:" + k); } catch { return null; } },
    set(k, v) { try { if (v) localStorage.setItem("issues:" + k, v); else localStorage.removeItem("issues:" + k); } catch { /* private window */ } },
  };

  let toasting;
  function toast(text, href) {
    $$(".toast").forEach((t) => t.remove());
    const t = document.createElement(href ? "a" : "div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.textContent = text;
    if (href) t.href = href;
    document.body.append(t);
    clearTimeout(toasting);
    if (!href) toasting = setTimeout(() => t.remove(), Math.max(4000, text.length * 65));
  }

  // --- Replacing what changed ---

  /** A part as the server wrote it: without what the reader's own clicks and this script changed. */
  function bare(part) {
    const c = part.cloneNode(true);
    for (const t of $$("time", c)) { t.textContent = ""; t.removeAttribute("title"); }
    for (const e of [c, ...$$("[open], [hidden], .busy", c)]) { e.removeAttribute("open"); e.removeAttribute("hidden"); e.classList.remove("busy"); if (!e.getAttribute("class")) e.removeAttribute("class"); }
    for (const d of $$("datalist", c)) d.textContent = "";
    return c.outerHTML;
  }

  /** Whether somebody is writing in a part, or left something in it that is kept nowhere else. */
  function inUse(part) {
    const at = document.activeElement;
    if (at && part.contains(at) && at.matches("textarea, select, input:not([type=checkbox]):not([type=radio])")) return true;
    return $$("textarea, input", part).some((f) => f.dataset.uploading || (!f.dataset.draft && f.type !== "hidden" && !f.dataset.box && (f.type === "checkbox" || f.type === "radio" ? f.checked !== f.defaultChecked : f.type !== "file" && f.value !== f.defaultValue)));
  }

  function foldsOf(part) {
    const seen = {};
    return [part, ...$$("details", part)].filter((d) => d.matches("details")).map((d) => {
      const name = d.dataset.fold || (d.querySelector("summary") ? d.querySelector("summary").textContent.trim() : "");
      seen[name] = (seen[name] || 0) + 1;
      return [name + "#" + seen[name], d];
    });
  }

  function put(old, next) {
    if (bare(old) === bare(next)) {
      const times = $$("time", next);
      $$("time", old).forEach((t, k) => { if (times[k] && !t.hasAttribute("data-day") && !t.hasAttribute("data-exact")) t.textContent = times[k].textContent; });
      return;
    }
    const open = new Map(foldsOf(old).map(([name, d]) => [name, d.open]));
    const part = document.importNode(next, true);
    for (const [name, d] of foldsOf(part)) if (open.has(name)) d.open = open.get(name);
    old.replaceWith(part);
    ready(part);
  }

  function swap(doc, sent) {
    const live = $("#live"), fresh = $("#live", doc);
    if (live && fresh && fresh.dataset.v) live.dataset.v = fresh.dataset.v;
    if (doc.title) document.title = doc.title;
    const mine = sent && sent.closest("[data-part]");
    const top = (p) => !p.parentElement.closest("[data-part]");
    const replace = (old) => {
      const next = $('[data-part="' + CSS.escape(old.dataset.part) + '"]', doc);
      // Gone: one of several that stand in another part, as a question that was decided elsewhere.
      if (!next) { if (old === mine || (!top(old) && !inUse(old))) old.remove(); return; }
      if (old !== mine && !old.contains(mine) && inUse(old)) $$("[data-part]", old).forEach(replace);
      else put(old, next);
    };
    $$("[data-part]").filter(top).forEach(replace);
  }

  const parse = (html) => new DOMParser().parseFromString(html, "text/html");
  let last = Date.now();
  /** Brings the page up to date. The part that "from" is in is replaced even if somebody is writing in it. */
  async function refresh(from) {
    const res = await fetch(location.href);
    if (!res.ok || new URL(res.url).pathname !== location.pathname) return false;
    swap(parse(await res.text()), from);
    last = Date.now();
    return true;
  }

  // --- Sending ---

  const signIn = () => toast("You are signed out. What you wrote is kept on this device. Sign in again →", "/auth/login?next=" + encodeURIComponent(location.pathname + location.search));

  /** What a refusal says. */
  function reason(status, text) {
    if (text.startsWith("{")) { try { text = JSON.parse(text).error || text; } catch { /* as it is */ } }
    return text && text.length < 600 && !text.startsWith("<") ? text : "It did not work (" + status + "). Try again.";
  }

  /** Sends a change that came from a form or control, and shows the page as it is after it. */
  async function post(url, data, from) {
    let res, text;
    try {
      res = await fetch(url, { method: "POST", body: data });
      text = await res.text();
    } catch {
      toast("The site cannot be reached. What you wrote is still here.");
      return false;
    }
    const to = new URL(res.url);
    if (to.pathname.startsWith("/auth/")) { signIn(); return false; }
    if (!res.ok) {
      if (res.status === 409 && from.matches("form") && from.elements.namedItem("base")) await clash(from);
      else toast(reason(res.status, text));
      // What was decided on is not what it was: the question as it is now takes its place, with what was written so far.
      if (res.status === 409) refresh(from.matches("form") && from.elements.namedItem("decides") ? from : undefined).catch(() => {});
      return false;
    }
    if (from.matches("form")) sent(from);
    if (to.pathname !== location.pathname || !$("#live")) { location.href = res.url; return true; }
    swap(parse(text), from);
    last = Date.now();
    return true;
  }

  /** Forgets the drafts of a form whose text has arrived, and folds it. */
  function sent(form) {
    for (const f of $$("[data-draft]", form)) store.set("draft:" + f.dataset.draft, null);
    const d = form.closest("details.edit, details.pick");
    if (d) d.open = false;
    if (form.hasAttribute("data-clear") || d) { form.reset(); write(form); $$("textarea", form).forEach(fit); }
  }

  async function send(form, by) {
    if (form.classList.contains("busy")) return;
    form.classList.add("busy");
    try {
      await Promise.all(uploads);
      const data = new URLSearchParams();
      for (const [k, v] of new FormData(form)) if (typeof v === "string") data.append(k, v);
      if (by && by.name) data.append(by.name, by.value);
      await post(form.getAttribute("action"), data, form);
    } finally {
      form.classList.remove("busy");
    }
  }

  /** The description was changed in the same place by somebody else: shows what it says now, for the writer to join both. */
  async function clash(form) {
    const base = form.elements.namedItem("base");
    try {
      const doc = parse(await (await fetch(location.pathname)).text());
      const now = $("textarea[name=base]", doc);
      if (!now) throw 0;
      base.value = now.value;
      $$(".clash", form).forEach((x) => x.remove());
      const box = document.createElement("div");
      box.className = "clash";
      const title = document.createElement("p");
      title.textContent = "Somebody changed the same place while you were writing. This is what the description says now. Take over what you need: Save replaces it with your text.";
      const text = document.createElement("pre");
      text.textContent = now.value;
      box.append(title, text);
      $("textarea[name=body]", form).after(box);
      box.scrollIntoView({ block: "nearest" });
    } catch {
      toast("The description changed meanwhile. Copy your text and reload the page.");
    }
  }

  document.addEventListener("submit", (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || e.defaultPrevented) return;
    if (form.hasAttribute("data-filters")) { e.preventDefault(); filter(form); }
    else if (form.hasAttribute("data-send")) { e.preventDefault(); send(form, e.submitter); }
  });

  // --- Filters: the list follows what is typed ---

  let turn = 0, typing;
  async function filter(form) {
    clearTimeout(typing);
    const q = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (v) q.append(k, v);
    const url = form.getAttribute("action") + (String(q) ? "?" + q : "");
    const mine = ++turn;
    if (!$("#live")) { location.href = url; return; }
    try {
      const res = await fetch(url);
      const text = await res.text();
      if (mine !== turn) return;
      if (!res.ok || new URL(res.url).pathname !== location.pathname) { location.href = url; return; }
      history.replaceState(null, "", url);
      swap(parse(text));
      last = Date.now();
    } catch {
      toast("The site cannot be reached.");
    }
  }

  // --- States: from an icon's menu, or by dragging a card ---

  const here = () => location.pathname + location.search;
  async function move(key, state, from) {
    const row = from.closest("li") || from;
    row.classList.add("busy");
    await post("/issues/" + key, new URLSearchParams({ csrf, state, back: here() }), from);
    row.classList.remove("busy");
  }

  const closeMenu = () => $$(".menu-state").forEach((m) => m.remove());
  function stateMenu(button) {
    const again = $(".menu-state");
    closeMenu();
    if (again && again.of === button) return;
    const menu = document.createElement("div");
    menu.className = "menu-state";
    menu.of = button;
    menu.setAttribute("role", "menu");
    for (const [value, name] of STATES) {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", String(value === button.dataset.state));
      b.innerHTML = '<svg class="st st-' + value + '" width="15" height="15" aria-hidden="true"><use href="#st-' + value + '"/></svg>';
      b.append(name);
      b.addEventListener("click", () => { closeMenu(); if (value !== button.dataset.state) move(button.dataset.stateOf, value, button); });
      menu.append(b);
    }
    document.body.append(menu);
    const r = button.getBoundingClientRect();
    const down = r.bottom + menu.offsetHeight + 8 < innerHeight || r.top < menu.offsetHeight + 8;
    menu.style.top = scrollY + (down ? r.bottom + 4 : r.top - menu.offsetHeight - 4) + "px";
    menu.style.left = scrollX + Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + "px";
    $("[aria-checked=true]", menu).focus({ preventScroll: true });
  }

  let lifted;
  const over = (col) => $$("[data-column]").forEach((c) => c.classList.toggle("over", c === col));
  document.addEventListener("dragstart", (e) => {
    const card = element(e.target).closest(".card-issue[draggable=true]");
    if (!card) return;
    lifted = card;
    e.dataTransfer.setData("text/plain", card.dataset.key);
    e.dataTransfer.effectAllowed = "move";
    setTimeout(() => card.classList.add("lifted"));
  });
  document.addEventListener("dragend", () => { if (lifted) lifted.classList.remove("lifted"); lifted = undefined; over(); });

  // --- Writing: drafts, pictures, preview ---

  const fits = window.CSS && CSS.supports("field-sizing", "content");
  function fit(area) {
    if (fits || !area.offsetParent) return;
    area.style.height = "auto";
    area.style.height = Math.min(area.scrollHeight + 2, innerHeight * 0.7) + "px";
  }

  /** Back from the preview to the text. */
  function write(form) {
    const box = $("[data-preview]", form), button = $("[data-toggle-preview]", form);
    if (!box || box.hidden) return;
    box.hidden = true;
    $("textarea[data-upload]", form).hidden = false;
    button.textContent = button.dataset.preview;
  }

  async function preview(button) {
    const form = button.form, box = $("[data-preview]", form), area = $("textarea[data-upload]", form);
    if (!box.hidden) { write(form); area.focus(); return; }
    try {
      const res = await fetch("/issues/preview", { method: "POST", headers: { "content-type": "application/json", "x-csrf": csrf }, body: JSON.stringify({ text: area.value }) });
      if (new URL(res.url).pathname.startsWith("/auth/")) { signIn(); return; }
      if (!res.ok) { toast(reason(res.status, await res.text())); return; }
      box.innerHTML = (await res.json()).html;
      box.hidden = false;
      area.hidden = true;
      button.dataset.preview = button.textContent;
      button.textContent = button.dataset.write;
    } catch {
      toast("The site cannot be reached. What you wrote is still here.");
    }
  }

  const uploads = new Set();
  const changed = (area) => area.dispatchEvent(new Event("input", { bubbles: true }));

  /** A picture as a kind that browsers show: others that this one can read (HEIC on an iPad) become JPEG. */
  async function shown(file) {
    if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return file;
    try {
      const map = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 4096 / Math.max(map.width, map.height));
      canvas.width = Math.round(map.width * scale);
      canvas.height = Math.round(map.height * scale);
      canvas.getContext("2d").drawImage(map, 0, 0, canvas.width, canvas.height);
      return await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no()), "image/jpeg", 0.9));
    } catch {
      throw new Error((file.name || "This file") + " is not a picture that can be shown here. Use PNG, JPEG, WebP or GIF.");
    }
  }

  let count = 0;
  async function upload(area, file) {
    const name = (file.name || "").replace(/[\[\]()\\\s]+/g, " ").trim() || "picture";
    const mark = "![Uploading " + name + " (" + ++count + ")…]()";
    const at = area.selectionStart, before = area.value.slice(0, at), after = area.value.slice(area.selectionEnd);
    const lead = !before || before.endsWith("\n") ? "" : "\n";
    area.value = before + lead + mark + "\n" + after;
    area.selectionStart = area.selectionEnd = (before + lead + mark).length + 1;
    area.dataset.uploading = String(Number(area.dataset.uploading || 0) + 1);
    let text = "";
    try {
      const res = await fetch("/issues/files?project=" + encodeURIComponent(area.dataset.upload) + "&name=" + encodeURIComponent(name.slice(0, 200)), {
        method: "POST", headers: { "x-csrf": csrf, "content-type": "application/octet-stream" }, body: await shown(file),
      });
      if (new URL(res.url).pathname.startsWith("/auth/")) signIn();
      else if (!res.ok) toast(reason(res.status, await res.text()));
      else text = "![" + name.replace(/ ?\.[a-z0-9]{2,5}$/i, "") + "](" + (await res.json()).path + ")";
    } catch (e) {
      toast(e instanceof TypeError ? "The picture did not arrive. Try again." : e.message);
    }
    const start = area.selectionStart, was = area.value.indexOf(mark);
    area.value = area.value.replace(text ? mark : mark + "\n", () => text);
    if (was >= 0 && start > was) area.selectionStart = area.selectionEnd = Math.max(was, start + text.length - mark.length - (text ? 0 : 1));
    if (Number(area.dataset.uploading) > 1) area.dataset.uploading = String(Number(area.dataset.uploading) - 1);
    else delete area.dataset.uploading;
    changed(area);
  }
  function take(area, files) {
    write(area.form);
    for (const file of files) {
      const p = upload(area, file).finally(() => uploads.delete(p));
      uploads.add(p);
    }
  }

  document.addEventListener("paste", (e) => {
    const area = element(e.target).closest("textarea[data-upload]");
    const files = area && e.clipboardData ? [...e.clipboardData.files].filter((f) => f.type.startsWith("image/")) : [];
    if (!files.length || e.clipboardData.getData("text/plain")) return;
    e.preventDefault();
    take(area, files);
  });
  const dropped = (e) => (e.dataTransfer && [...e.dataTransfer.types].includes("Files") ? element(e.target).closest("textarea[data-upload]") : null);
  document.addEventListener("dragover", (e) => {
    const area = dropped(e);
    $$("textarea.drop").forEach((x) => x !== area && x.classList.remove("drop"));
    if (area) { area.classList.add("drop"); e.preventDefault(); return; }
    if (!lifted) return;
    const col = element(e.target).closest("[data-column]");
    over(col);
    if (col) e.preventDefault();
  });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) { over(); $$("textarea.drop").forEach((x) => x.classList.remove("drop")); } });
  document.addEventListener("drop", (e) => {
    const area = dropped(e);
    if (area) {
      e.preventDefault();
      area.classList.remove("drop");
      take(area, e.dataTransfer.files);
      return;
    }
    const col = lifted && element(e.target).closest("[data-column]");
    if (!col) return;
    e.preventDefault();
    const card = lifted;
    over();
    if (card.closest("[data-column]") === col) return;
    $(".cards", col).prepend(card);
    move(card.dataset.key, col.dataset.column, card);
  });

  document.addEventListener("input", (e) => {
    const f = e.target;
    if (f.matches("textarea")) fit(f);
    if (f.dataset.draft && f.type === "radio") store.set("draft:" + f.dataset.draft, f.value);
    else if (f.dataset.draft && f.isConnected) {
      const base = f.form && f.form.elements.namedItem("base");
      store.set("draft:" + f.dataset.draft, f.value === f.defaultValue ? null : base ? JSON.stringify({ text: f.value, base: base.value }) : f.value);
    }
    if (f.matches("[data-filters] input[type=search]") && !e.isComposing) { clearTimeout(typing); typing = setTimeout(() => filter(f.form), 250); }
    if (f.hasAttribute("data-suggest-key")) {
      const key = f.form.elements.namedItem("key"), known = $$("#projects option").find((o) => o.value === f.value);
      if (!key.value || key.dataset.guess === key.value) key.value = key.dataset.guess = known ? known.dataset.key : (f.value.normalize("NFKD").match(/[A-Za-z0-9]/g) || []).join("").replace(/^\d+/, "").slice(0, 3).toUpperCase();
    }
  });
  document.addEventListener("compositionend", (e) => { if (e.target.matches("[data-filters] input[type=search]")) filter(e.target.form); });

  document.addEventListener("change", async (e) => {
    const f = e.target;
    if (f.matches("[data-auto]")) { f.blur(); f.form.requestSubmit(); }
    else if (f.matches("[data-filters] select")) filter(f.form);
    else if (f.matches("[data-pick]")) { take($("textarea[data-upload]", f.form), f.files); f.value = ""; }
    else if (f.matches("[data-box]")) {
      f.disabled = true;
      const done = await post("/issues/" + $("#live").dataset.issue + "/box", new URLSearchParams({ csrf, line: f.dataset.box, text: f.dataset.text, done: f.checked ? "1" : "0" }), f);
      if (!done) f.checked = !f.checked;
      f.disabled = false;
    }
  });

  document.addEventListener("click", (e) => {
    const at = element(e.target);
    const state = at.closest("[data-state-of]");
    if (state) { stateMenu(state); return; }
    if (!at.closest(".menu-state")) closeMenu();
    if (at.closest("[data-toggle-preview]")) { preview(at.closest("[data-toggle-preview]")); return; }
    const cancel = at.closest("[data-close]");
    if (cancel) {
      for (const f of $$("[data-draft]", cancel.form)) store.set("draft:" + f.dataset.draft, null);
      $$(".clash", cancel.form).forEach((x) => x.remove());
      write(cancel.form);
      cancel.closest("details").open = false;
      return;
    }
    const summary = at.closest("summary");
    const fold = summary && !at.closest("a, button") && summary.parentElement;
    if (fold && fold.dataset.fold) store.set("fold:" + fold.dataset.fold, fold.open ? "0" : "1");
  });

  /** A field that has to be filled in but is behind its preview. */
  document.addEventListener("invalid", (e) => { if (e.target.hidden) write(e.target.form); }, true);

  /** What opens is ready to be written in. */
  document.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!(d instanceof HTMLDetailsElement) || !d.open) return;
    $$("textarea", d).forEach(fit);
  }, true);

  document.addEventListener("focusin", async (e) => {
    const f = e.target;
    if (!f.matches("[data-options]") || f.dataset.ready) return;
    f.dataset.ready = "1";
    try {
      const { issues } = await (await fetch("/issues/options?project=" + encodeURIComponent(f.dataset.options))).json();
      f.list.replaceChildren(...issues.filter((i) => i.key !== $("#live").dataset.issue).map((i) => new Option("", i.key + " " + i.title)));
    } catch { delete f.dataset.ready; }
  });

  document.addEventListener("keydown", (e) => {
    const at = element(e.target), menu = $(".menu-state");
    if (menu) {
      const items = $$("button", menu), k = items.indexOf(document.activeElement);
      if (e.key === "Escape") { const b = menu.of; closeMenu(); if (b.isConnected) b.focus(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(k + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus(); }
      return;
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && at.matches("textarea") && at.form) { e.preventDefault(); at.form.requestSubmit($("button[type=submit]", at.form)); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || at.matches("input, textarea, select") || at.isContentEditable) return;
    if (e.key === "/" && $("[data-filters] input[type=search]")) { e.preventDefault(); $("[data-filters] input[type=search]").focus(); }
    if (e.key === "c" && $("a[data-new]")) location.href = $("a[data-new]").href;
  });

  /** Makes what just arrived ready: the reader's folds, their drafts, and what needs this script. */
  function ready(root) {
    root.dispatchEvent(new CustomEvent("parts", { bubbles: true }));
    for (const d of $$("details[data-fold]", root)) { const was = store.get("fold:" + d.dataset.fold); if (was) d.open = was === "1"; }
    for (const x of $$("label.pictures[hidden], [data-toggle-preview][hidden]", root)) x.hidden = false;
    for (const f of $$("[data-draft]", root)) {
      const saved = store.get("draft:" + f.dataset.draft);
      if (f.type === "radio") { f.checked = saved === f.value; continue; }
      if (!saved || f.value !== f.defaultValue) continue;
      const base = f.form && f.form.elements.namedItem("base");
      if (base) {
        try { const d = JSON.parse(saved); f.value = d.text; base.value = d.base; } catch { continue; }
      } else f.value = saved;
      const fold = f.closest("details.edit");
      if (fold) fold.open = true;
    }
    $$("textarea", root).forEach(fit);
  }
  ready(document);

  // --- What others change ---

  let looking = false;
  async function look() {
    const live = $("#live");
    if (!live || !live.dataset.v || document.hidden || looking || lifted || $(".busy, .menu-state")) return;
    looking = true;
    try {
      const { v } = await (await fetch("/issues/pulse")).json();
      if (v !== live.dataset.v || Date.now() - last > 600000) await refresh();
    } catch { /* signed out or offline: the next change will tell */ } finally {
      looking = false;
    }
  }
  setInterval(look, 30000);
  document.addEventListener("visibilitychange", look);
  window.addEventListener("pageshow", (e) => { if (e.persisted) look(); });
})();`;
