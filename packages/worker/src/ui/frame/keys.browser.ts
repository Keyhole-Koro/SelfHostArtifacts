/**
 * Single keys: "/" goes to the field that finds something, "c" begins a new issue or page. What a key presses says so itself
 * (aria-keyshortcuts), so a key does nothing on a screen that has no such thing.
 */
import { all, elementOf } from "../dom.browser.ts";

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
  const within = elementOf(event.target);
  if (within?.matches("input, textarea, select") || (within as HTMLElement | null)?.isContentEditable) return;
  const those = all(`[aria-keyshortcuts="${CSS.escape(event.key)}"]`).filter((one) => one.checkVisibility());
  // The search of the whole site is for the screens that have none of their own.
  const pressed = those.find((one) => one.closest("main")) ?? those[0];
  if (!pressed) return;
  event.preventDefault();
  if (pressed instanceof HTMLInputElement) {
    pressed.select();
    pressed.scrollIntoView({ block: "nearest" }); // where one has scrolled away from it
  } else pressed.click();
});
