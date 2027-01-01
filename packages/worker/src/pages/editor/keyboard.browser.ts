/**
 * The keyboard of a phone or a tablet covers the lower part of the page, and the browser does not say so to the layout:
 * the tools would scroll away, and the line that says how saving goes would lie under the keys. As long as it is up, the
 * screen is as high as what is left of it.
 */

/** What is missing by more than this is a keyboard, and no bar of the browser. */
const KEYBOARD = 80;

export function stayAboveKeyboard(over: AbortSignal): void {
  const seen = window.visualViewport;
  const app = document.querySelector<HTMLElement>(".app");
  if (!seen || !app) return;
  const follow = () => {
    // Whoever has zoomed in sees a part of the page, and moves it themselves.
    const isUp = !over.aborted && seen.scale === 1 && innerHeight - seen.height > KEYBOARD;
    app.classList.toggle("typing", isUp);
    app.style.height = isUp ? `${seen.height}px` : "";
    app.style.translate = isUp ? `0 ${seen.offsetTop}px` : "";
  };
  for (const type of ["resize", "scroll"]) seen.addEventListener(type, follow, { signal: over });
  // What the server has drawn knows nothing of the keys: after an answer that was sent with them up, they are up still.
  document.addEventListener("turned", follow, { signal: over });
  over.addEventListener("abort", follow);
  follow();
}
