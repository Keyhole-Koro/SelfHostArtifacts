import { on } from "./dom.browser.ts";

/** A button with data-copy puts that into the clipboard, and says so with the word in data-copied. */
on("click", "button[data-copy]", async (button: HTMLButtonElement) => {
  const { copy = "", copied = "✓" } = button.dataset;
  const text = copy.startsWith("/") ? location.origin + copy : copy;
  button.dataset["label"] ||= button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = copied;
  } catch {
    window.prompt("", text);
  }
  setTimeout(() => {
    button.textContent = button.dataset["label"]!;
  }, 1500);
});
