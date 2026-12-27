/**
 * The button in the settings that lets pages be found by their meaning, as /assets/index-pages.js. The site adds a few of
 * them each time that it is asked, so this asks until none is left.
 */
import { csrf, find, on } from "../ui/dom.browser.ts";

interface Answer {
  indexed?: number;
  left?: number;
  total?: number;
  error?: string;
}

on("click", "[data-index] button", async (button: HTMLButtonElement) => {
  const box = button.closest<HTMLElement>("[data-index]")!;
  const words = JSON.parse(box.dataset["index"]!) as { adding: string; some: string; failed: string };
  const line = find("p", box);
  const before = button.textContent;
  button.disabled = true;
  button.textContent = words.adding;
  for (;;) {
    const { indexed = 0, left = 0, total = 0, error } = await addSome().catch((): Answer => ({ error: words.failed }));
    if (!box.isConnected) return; // They have gone to another screen. The rest waits for the next time.
    if (error) {
      line.textContent = error;
      button.textContent = before;
      button.disabled = false;
      return;
    }
    if (!left || !indexed) return location.reload();
    line.textContent = words.some.replace("{done}", String(total - left)).replace("{total}", String(total));
    find(".bar i", box).style.width = `${(100 * (total - left)) / total}%`;
  }
});

async function addSome(): Promise<Answer> {
  const headers = { "content-type": "application/json", "x-csrf": csrf() };
  return (await fetch("/settings/search/index", { method: "POST", headers, body: "{}" })).json();
}
