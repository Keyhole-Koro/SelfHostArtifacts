import { VIEWER as t } from "../pages/viewer-words.tsx";
import { SANDBOX_FLAGS } from "../render/content.ts";

/**
 * Papers in papers (see ui/paper-client.ts): the page in the viewer is the root paper, and a link
 * clicked or carried out of any paper opens another paper inside it. This renders only what the
 * script clones and places: a paper's template, the drag ghost, the drop zone and marker, and the
 * first-time tip. (The lines between papers, the tabs of folded papers and the corners of floating
 * papers are made by the script, above the papers they belong to.) The words the script swaps in are data attributes, so they stay here.
 */
export function PaperParts() {
  return (
    <>
      <template id="paper-template">
        <section class="pp pp-new" aria-label={t.paper} tabindex={-1}>
          <div class="pp-bar">
            <span class="pp-kind" data-page={t.paperKindPage} data-pdf={t.paperKindPdf} />
            <span class="pp-crumbs">
              <span class="pp-parent" />
              <span class="pp-sep" aria-hidden="true">
                /
              </span>
              <span class="pp-title" />
            </span>
            <a class="pp-tool pp-open" title={t.paperOpen} hidden>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
              </svg>
              <span class="pp-tool-text">{t.paperOpenShort}</span>
            </a>
            <a class="pp-tool pp-download" title={t.paperDownload} download hidden>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
              </svg>
              <span class="pp-tool-text">{t.paperDownload}</span>
            </a>
            <button
              type="button"
              class="pp-tool pp-float"
              title={t.paperFloatTitle}
              aria-pressed="false"
              data-off={t.paperFloat}
              data-off-title={t.paperFloatTitle}
              data-on={t.paperPutBack}
              data-on-title={t.paperPutBackTitle}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="7" width="14" height="13" rx="2" />
                <path d="M8 7V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
              </svg>
              <span class="pp-tool-text">{t.paperFloat}</span>
            </button>
            <button type="button" class="pp-tool pp-close" title={t.paperCloseTitle}>
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
              <span class="pp-tool-text">{t.paperClose}</span>
            </button>
          </div>
          <iframe class="pp-frame" sandbox={SANDBOX_FLAGS} title={t.paper} />
          <p class="pp-note" role="status" hidden />
        </section>
      </template>
      <div id="paper-ghost" class="paper-ghost" aria-hidden="true" hidden />
      <div id="paper-zone" class="paper-zone" aria-hidden="true" hidden />
      <div
        id="paper-marker"
        class="paper-marker"
        aria-hidden="true"
        data-open={t.paperOpensHere}
        data-move={t.paperMovesHere}
        hidden
      >
        <span class="paper-marker-text" />
      </div>
      <div id="paper-tip" class="paper-tip" role="status" hidden>
        <span>{t.paperTip}</span>
        <button type="button" class="paper-tip-ok">
          {t.paperTipOk}
        </button>
      </div>
    </>
  );
}

/** How papers are arranged, in the page's "…" menu. The script remembers the choice in this browser. */
export function PaperLayoutChoice() {
  return (
    <details data-section>
      <summary>{t.paperLayout}</summary>
      <div class="sect paper-layout">
        <label>
          <input type="radio" name="paper-layout" value="simple" />
          <span>
            <strong>{t.layoutSimple}</strong>
            <small>{t.layoutSimpleHint}</small>
          </span>
        </label>
        <label>
          <input type="radio" name="paper-layout" value="pip" />
          <span>
            <strong>{t.layoutPip}</strong>
            <small>{t.layoutPipHint}</small>
          </span>
        </label>
      </div>
    </details>
  );
}

export const PAPER_STYLES = `
.frame-area { flex: 1; display: block; position: relative; min-height: 0; min-width: 0; overflow: hidden; isolation: isolate; }
.frame-area > #frame { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.paper-ghost[hidden], .paper-marker[hidden], .paper-zone[hidden], .paper-tip[hidden], .pp-note[hidden], .pp-tool[hidden], .pp-divider[hidden], .pp-label[hidden], .pp-corner[hidden] { display: none !important; }
.pp { --hue: 210; position: absolute; left: 0; top: 0; width: 0; height: 0; box-sizing: border-box; overflow: hidden; border-radius: 8px; background: hsl(var(--hue) 40% 97%); container-type: inline-size; }
.pp::after { content: ""; position: absolute; inset: 0; z-index: 3; border: 1px solid hsl(var(--hue) 35% 78%); border-radius: inherit; pointer-events: none; }
.pp.focused::after { border-color: hsl(var(--hue) 60% 52%); box-shadow: inset 0 0 0 1px hsl(var(--hue) 60% 52%); }
.pp.pp-away { visibility: hidden; pointer-events: none; }
.pp:focus { outline: none; }
@media (prefers-color-scheme: dark) {
  .pp { background: hsl(var(--hue) 14% 14%); }
  .pp::after { border-color: hsl(var(--hue) 22% 32%); }
}
.pp-bar { position: absolute; left: 0; right: 0; top: 0; height: 34px; box-sizing: border-box; display: flex; align-items: center; gap: 4px; padding: 0 4px 0 8px; background: hsl(var(--hue) 45% 93%); border-bottom: 1px solid hsl(var(--hue) 35% 82%); cursor: grab; user-select: none; -webkit-user-select: none; touch-action: none; }
.pp.pp-nobar > .pp-bar { display: none; }
@media (prefers-color-scheme: dark) { .pp-bar { background: hsl(var(--hue) 20% 19%); border-bottom-color: hsl(var(--hue) 22% 28%); } }
.pp-kind { flex: none; padding: 1px 7px; border-radius: 999px; font-size: var(--text-xs); font-weight: 650; line-height: 1.5; background: hsl(var(--hue) 45% 85%); color: hsl(var(--hue) 50% 28%); }
@media (prefers-color-scheme: dark) { .pp-kind { background: hsl(var(--hue) 25% 28%); color: hsl(var(--hue) 50% 82%); } }
.pp-crumbs { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); }
.pp-parent, .pp-sep { color: var(--text-2); }
.pp-sep { margin: 0 6px; }
.pp-title { font-weight: 650; color: var(--text); }
.pp-tool { flex: none; display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 7px; border: 0; border-radius: 6px; background: none; color: var(--text-2); font: inherit; font-size: var(--text-xs); cursor: pointer; text-decoration: none; }
.pp-tool:hover { background: hsl(var(--hue) 40% 86%); color: var(--text); text-decoration: none; }
.pp-tool[aria-pressed="true"] { color: hsl(var(--hue) 60% 36%); background: hsl(var(--hue) 50% 88%); }
@media (prefers-color-scheme: dark) { .pp-tool:hover { background: hsl(var(--hue) 22% 26%); } .pp-tool[aria-pressed="true"] { color: hsl(var(--hue) 60% 75%); background: hsl(var(--hue) 25% 25%); } }
/* A narrow paper gives up words in steps: the paper it is in, then the words of its links, then all words. */
@container (max-width: 480px) { .pp-parent, .pp-sep { display: none; } }
@container (max-width: 400px) { a.pp-tool .pp-tool-text { display: none; } a.pp-tool { width: 26px; padding: 0; justify-content: center; } }
@container (max-width: 320px) { .pp-tool-text { display: none; } .pp-tool { width: 26px; padding: 0; justify-content: center; } }
.pp > .pp-frame { position: absolute; left: 0; top: 34px; width: 0; height: 0; border: 0; background: #fff; }
@media (prefers-color-scheme: dark) { .pp > .pp-frame { background: #1c1c1b; } }
.pp-note { position: absolute; z-index: 1; margin: 0; padding: var(--space-6) var(--space-4); box-sizing: border-box; text-align: center; color: var(--text-2); background: var(--surface); }
.pp-corner { --hue: 210; position: absolute; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none; background: linear-gradient(135deg, transparent 55%, hsl(var(--hue) 30% 55%) 55% 62%, transparent 62% 74%, hsl(var(--hue) 30% 55%) 74% 81%, transparent 81%); }
.pp.floating { box-shadow: 0 12px 36px rgba(0, 0, 0, 0.26); }
.frame-area:not(.pp-still) > .pp:not(.pp-new), .frame-area:not(.pp-still) > .pp:not(.pp-new) > .pp-frame, .frame-area:not(.pp-still) > #frame { transition: left 0.16s ease, top 0.16s ease, width 0.16s ease, height 0.16s ease; }
@media (prefers-reduced-motion: reduce) { .frame-area > .pp, .frame-area > .pp > .pp-frame, .frame-area > #frame { transition: none !important; } }
.frame-area.pp-still iframe { pointer-events: none; }
.pp-divider { position: absolute; cursor: col-resize; touch-action: none; background: transparent; }
.pp-divider[data-axis="y"] { cursor: row-resize; }
.pp-divider:hover, .pp-divider.on { background: var(--accent); }
.pp-label { --hue: 210; position: absolute; width: 22px; box-sizing: border-box; margin: 0; padding: 8px 0; display: flex; align-items: center; justify-content: center; writing-mode: vertical-rl; border: 1px solid hsl(var(--hue) 35% 74%); border-left: 0; border-radius: 0 11px 11px 0; background: hsl(var(--hue) 45% 90%); color: hsl(var(--hue) 45% 24%); font: inherit; font-size: var(--text-xs); font-weight: 650; letter-spacing: 0.03em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15); }
.pp-label:hover { background: hsl(var(--hue) 55% 84%); }
@media (prefers-color-scheme: dark) { .pp-label { background: hsl(var(--hue) 22% 22%); color: hsl(var(--hue) 50% 84%); border-color: hsl(var(--hue) 22% 34%); } }
.paper-ghost { position: fixed; z-index: 2000; pointer-events: none; max-width: 260px; padding: 3px 12px; border-radius: 999px; background: var(--accent); color: var(--accent-text); font-size: var(--text-sm); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22); }
.paper-zone { position: fixed; z-index: 1998; pointer-events: none; border-radius: 8px; outline: 2px dashed var(--accent); outline-offset: -2px; background: color-mix(in srgb, var(--accent) 7%, transparent); }
.paper-marker { position: fixed; z-index: 1999; pointer-events: none; background: var(--accent); border-radius: 3px; box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 25%, transparent); }
.paper-marker-text { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); padding: 2px 10px; border-radius: 999px; background: var(--accent); color: var(--accent-text); font-size: var(--text-xs); font-weight: 650; white-space: nowrap; }
.paper-tip { position: absolute; z-index: 1900; left: 50%; bottom: var(--space-4); transform: translateX(-50%); width: max-content; max-width: calc(100% - 32px); box-sizing: border-box; display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); color: var(--text); font-size: var(--text-sm); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.16); }
.paper-tip button { flex: none; }
/* "Comment on the selection" (the page's own) stays over the page, left of the papers beside it. */
.sel-btn { right: calc(16px + var(--paper-cover, 0px)); }
@media (min-width: 641px) { body.with-comments .sel-btn { right: calc(356px + var(--paper-cover, 0px)); } }
.paper-layout { display: grid; gap: var(--space-2); }
.paper-layout label { display: flex; gap: var(--space-2); align-items: flex-start; cursor: pointer; }
.paper-layout input { margin-top: 4px; }
.paper-layout strong { display: block; font-weight: 600; }
.paper-layout small { display: block; color: var(--text-2); font-size: var(--text-xs); }
@media (max-width: 720px) {
  /* Each paper covers the screen, above the side list and the comments when they open over it. */
  .frame-area { isolation: auto; }
  .pp { position: fixed !important; left: 0 !important; top: 0 !important; width: 100% !important; height: 100% !important; border-radius: 0; }
  .pp.pp-away { visibility: visible; pointer-events: auto; }
  .pp::after { display: none; }
  .pp > .pp-frame, .pp > .pp-note { left: 0 !important; top: 44px !important; width: 100% !important; height: calc(100% - 44px) !important; visibility: visible !important; }
  .pp.pp-nobar > .pp-bar { display: flex; }
  .pp-bar { height: 44px; cursor: default; }
  .pp-float, .pp-divider, .pp-corner, .pp-label, .paper-tip { display: none !important; }
}
`;
