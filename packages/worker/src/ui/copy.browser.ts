import { on } from "./dom.browser.ts";

/**
 * A button with data-copy puts that into the clipboard, a path as an address, and says so with the word in data-copied. One
 * with data-copy-from takes the text of the field that has this id, as it is.
 */
on("click", "button[data-copy], button[data-copy-from]", async (button: HTMLButtonElement) => {
  const { copy = "", copied = "✓", copyFrom } = button.dataset;
  const field = copyFrom && document.getElementById(copyFrom);
  const text =
    field instanceof HTMLTextAreaElement ? field.value : /^\/\S*$/.test(copy) ? location.origin + copy : copy;
  const words = button.querySelector(".t") ?? button; // beside a sign
  button.dataset["label"] ||= words.textContent;
  try {
    await navigator.clipboard.writeText(text);
    words.textContent = copied;
  } catch {
    window.prompt("", text);
  }
  setTimeout(() => {
    words.textContent = button.dataset["label"]!;
  }, 1500);
});
