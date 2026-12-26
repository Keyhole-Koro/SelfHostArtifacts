/**
 * What a menu does that has a form in it (details[data-menu], which ui/frame.browser.ts opens and closes): after the site
 * has not taken what was written there, one is in the field again that has to be corrected.
 */

/** A field in which one writes. What is ticked or picked needs no caret. */
const WRITTEN = "textarea, input:not([type=hidden], [type=checkbox], [type=radio])";

for (const failed of ["refused", "unsent"])
  document.addEventListener(failed, ({ target }) => {
    const form = target as HTMLFormElement;
    const menu = form.closest<HTMLDetailsElement>("details[data-menu]");
    const field = form.querySelector<HTMLElement>(WRITTEN);
    if (!menu || !field) return;
    menu.open = true;
    field.focus();
  });
