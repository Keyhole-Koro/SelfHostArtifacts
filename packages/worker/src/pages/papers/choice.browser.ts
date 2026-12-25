/** Which layout the reader has picked, in the panel beside the page. This browser remembers it. */
import { all, make, on } from "../../ui/dom.browser.ts";
import { keep, kept } from "../../ui/kept.browser.ts";
import type { Desk } from "./desk.browser.ts";

const KEY = "artifact.paperLayout";
const CHOICES = 'input[name="paper-layout"]';

let loading: Promise<boolean> | undefined;
/** The engine is a script of its own, which nobody loads who does not pick it. Says whether it is there. */
function loadEngine(src: string): Promise<boolean> {
  loading ??= new Promise((resolve) => {
    const onload = () => resolve(globalThis.PaperPip !== undefined);
    const onerror = () => {
      loading = undefined; // It is tried again when it is picked again.
      resolve(false);
    };
    document.head.append(make("script", { src, onload, onerror }));
  });
  return loading;
}

export function layOutAsPicked(desk: Desk): void {
  const { stage, papers } = desk;
  let layout = "simple";
  /** The panel comes and goes. */
  const check = () => {
    for (const choice of all<HTMLInputElement>(CHOICES)) choice.checked = choice.value === layout;
  };
  let picks = 0;
  /** Without the engine, papers have the simple layout. */
  const pick = async (value: string) => {
    const mine = ++picks;
    const makeEngine =
      value === "pip" && (await loadEngine(stage.about.engine)) ? globalThis.PaperPip?.createEngine : undefined;
    if (mine !== picks) return; // The reader has picked again while it was loading.
    layout = makeEngine ? "pip" : "simple";
    papers.layOutWith(() => makeEngine?.());
    check();
    desk.draw();
  };
  if (kept(KEY) === "pip") void pick("pip");
  check();
  stage.when("told", check);
  const picked = ({ value }: HTMLInputElement) => {
    keep(KEY, value);
    void pick(value);
  };
  on("change", CHOICES, picked, stage.over);
}
