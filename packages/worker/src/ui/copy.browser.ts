import { on } from "./dom.browser.ts";

/** A button with data-copy puts that into the clipboard, a path as an address, and says so with the word in data-copied. */
on("click", "button[data-copy]", async (button: HTMLButtonElement) => {
  const { copy = "", copied = "✓" } = button.dataset;
  const text = /^\/\S*$/.test(copy) ? location.origin + copy : copy;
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
