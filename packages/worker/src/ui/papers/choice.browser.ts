/** Which layout the reader has picked, in the page's menu. This browser remembers it. */
import { all, make } from "../dom.browser.ts";
import { draw } from "./draw.browser.ts";
import { remember, remembered } from "./kept.browser.ts";
import { area, papers } from "./viewer.browser.ts";

const KEY = "artifact.paperLayout";
const choices = all<HTMLInputElement>('input[name="paper-layout"]');

let loading: Promise<boolean> | undefined;
/** The engine is a script of its own, which nobody loads who does not pick it. Says whether it is there. */
function loadEngine(): Promise<boolean> {
  loading ??= new Promise((resolve) => {
    const onload = () => resolve(globalThis.PaperPip !== undefined);
    const onerror = () => {
      loading = undefined; // It is tried again when it is picked again.
      resolve(false);
    };
    document.head.append(make("script", { src: "/assets/paper-pip.js", onload, onerror }));
  });
  return loading;
}

let picks = 0;
/** Without the engine, papers have the simple layout. */
async function pick(value: string): Promise<void> {
  const mine = ++picks;
  const makeEngine = value === "pip" && (await loadEngine()) ? globalThis.PaperPip?.createEngine : undefined;
  if (mine !== picks) return; // The reader has picked again while it was loading.
  papers.layOutWith(() => makeEngine?.());
  area.dataset.layout = makeEngine ? "pip" : "simple";
  check(area.dataset.layout);
  draw();
}
function check(value: string): void {
  for (const choice of choices) choice.checked = choice.value === value;
}

const last = remembered(KEY) === "pip" ? "pip" : "simple";
check(last);
area.dataset.layout = "simple";
if (last === "pip") void pick(last);
for (const choice of choices)
  choice.addEventListener("change", () => {
    remember(KEY, choice.value);
    void pick(choice.value);
  });
