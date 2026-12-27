/**
 * What one writes in an issue, as /assets/issue.js: with pictures and a preview, and with boxes in a description that can
 * be ticked. The screens work without it, and it sends nothing by itself that is a form: the script of the frame does that
 * (ui/frame/turn.browser.ts).
 *
 * Here is what happens when; how it is done is in the files beside this one, each with the state that it needs.
 */
import { all, find, isConverting, on } from "../../ui/dom.browser.ts";
import { forgetDrafts, isBegun, keepDraft } from "../../ui/drafts.browser.ts";
import { forgetTicks, showBoxes, tick } from "./boxes.browser.ts";
import {
  dropPictures,
  holdPictures,
  isTaking,
  markField,
  pastePictures,
  pickPictures,
  picturesArrived,
} from "./pictures.browser.ts";
import { leavePreview, togglePreview } from "./preview.browser.ts";

// --- Pictures ---

on("paste", "textarea[data-upload]", pastePictures);
on("change", "[data-pick]", pickPictures);
document.addEventListener("dragover", holdPictures);
document.addEventListener("drop", dropPictures);
document.addEventListener("dragleave", ({ relatedTarget }) => {
  if (!relatedTarget) markField(); // out of the window
});

// A text goes when its pictures have arrived. If one does not, whoever wrote it decides what to do.
document.addEventListener(
  "submit",
  async (event) => {
    const form = event.target as HTMLFormElement;
    if (!isTaking(form)) return;
    event.preventDefault();
    if (form.ariaBusy === "true") return;
    const { submitter } = event;
    form.ariaBusy = "true";
    const haveArrived = await picturesArrived(form);
    form.ariaBusy = null;
    if (haveArrived) form.requestSubmit(submitter);
  },
  true, // before the script of the frame, which leaves alone what is stopped here
);

// --- The preview ---

on("click", "[data-toggle-preview]", togglePreview);
document.addEventListener(
  "invalid",
  ({ target }) => {
    // Something is missing in a text that is behind its preview.
    if (target instanceof HTMLTextAreaElement && target.hidden) leavePreview(target.form!);
  },
  true, // It does not bubble.
);

// --- Boxes ---

on("change", "input[data-box]", tick);
document.addEventListener("turned", showBoxes);
document.addEventListener("refused", showBoxes);
document.addEventListener("unsent", forgetTicks);

// --- Going on, and the end of writing ---

/** The way to a text that was begun and is not saved yet. */
function showBegun(): void {
  for (const link of all("a[data-goes-on]")) link.hidden = !link.dataset["goesOn"]!.split(" ").some(isBegun);
}
showBegun();
document.addEventListener("turned", showBegun);

on("click", "a[data-give-up]", (link) => forgetDrafts(link.closest("form")!));
// It has arrived, or they do not want to say it any more.
on("reset", "form", (form: HTMLFormElement) => {
  forgetDrafts(form);
  leavePreview(form);
  const fold = form.closest<HTMLDetailsElement>("details.edit");
  if (!fold) return;
  // Whoever was in it with the keys goes on from the word that opens it (ui/comment.browser.ts).
  const had = fold.contains(document.activeElement);
  fold.open = false;
  if (had) fold.querySelector<HTMLElement>(":scope > summary")?.focus({ preventScroll: true });
});

/**
 * Others have changed the description in the same place. The screen has it now as they left it: that is shown beside what
 * one has written, which is made from it from here on.
 */
document.addEventListener("refused", (event) => {
  if ((event as CustomEvent).detail !== "body_conflict") return;
  const form = event.target as HTMLFormElement;
  const base = find<HTMLTextAreaElement>("textarea[name=base]", form);
  if (base.value === base.defaultValue) return; // The site could not be asked for it.
  base.value = base.defaultValue;
  keepDraft(find<HTMLTextAreaElement>("textarea[name=body]", form));
  const clash = find<HTMLDetailsElement>("[data-clash]", form);
  clash.open = true;
  clash.scrollIntoView({ block: "nearest" });
});

// --- Single fields ---

/** Fills the list of a field for an issue's key, the first time that somebody goes there. */
on("focusin", "[data-options]", async (field: HTMLInputElement) => {
  const list = field.list!;
  if (list.options.length) return;
  const answer = await fetch(`/issues/options?project=${encodeURIComponent(field.dataset["options"]!)}`).catch(
    () => null,
  );
  if (!answer?.ok) return; // The next time, then.
  const { issues }: { issues: { key: string; title: string }[] } = await answer.json();
  const others = issues.filter(({ key }) => location.pathname !== `/issues/${key}`);
  list.replaceChildren(...others.map(({ key, title }) => new Option("", `${key} ${title}`)));
});

/** A title is one line, however many it takes on a phone. */
on("keydown", "textarea.title", (title: HTMLTextAreaElement, event) => {
  if (event.key !== "Enter" || isConverting(event) || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  find("textarea[name=body]", title.form!).focus();
});

/** The labels of a new issue: the button that opens them says which are picked. */
on("input", ".choose .labels", (labels: HTMLElement) => {
  const picked = all<HTMLInputElement>("input", labels).filter(({ type, checked, value }) =>
    type === "checkbox" ? checked : value.trim(),
  );
  const button = find("[data-labels]", labels);
  find("span", button).textContent = picked.map(({ value }) => value.trim()).join(", ") || button.dataset["labels"]!;
});
/** Enter in the field for another label is not meant for the whole issue. */
on("keydown", ".choose .labels input", (_, event) => {
  if (event.key === "Enter") event.preventDefault();
});
