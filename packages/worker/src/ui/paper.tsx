import { SANDBOX_FLAGS } from "../content.ts";
import { VIEWER } from "../words/viewer.tsx";

/**
 * The paper beside the page in the viewer (see ui/paper-client.ts for how it moves). It goes in
 * the frame's area, after the frame: docked, it takes a share of the area's width; floating, it
 * sits over the page. `base` is the page's content URL up to the token, for its PDFs; `id` and
 * `version` say which page that is, for downloading its PDFs; `csrf` is for renewing the lease of
 * another page shown in the paper.
 */
export function Paper(props: { base: string; id: string; version: number; csrf: string }) {
  const t = VIEWER;
  return (
    <>
      <div
        id="paper-split"
        class="paper-split"
        role="separator"
        aria-orientation="vertical"
        aria-label={t.paperWidth}
        aria-valuemin="20"
        aria-valuemax="80"
        tabindex={0}
        hidden
      />
      <section id="paper" class="paper" data-base={props.base} data-id={props.id} data-version={String(props.version)} data-csrf={props.csrf} aria-label={t.paper} hidden>
        <div id="paper-bar" class="paper-bar">
          <span id="paper-title" class="paper-title" />
          <button type="button" id="paper-left" class="paper-tool" title={t.paperLeft} aria-label={t.paperLeft} aria-pressed="false">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M3 6a2 2 0 0 1 2-2h5v16H5a2 2 0 0 1-2-2z" fill="currentColor" />
            </svg>
          </button>
          <button type="button" id="paper-right" class="paper-tool" title={t.paperRight} aria-label={t.paperRight} aria-pressed="false">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5z" fill="currentColor" />
            </svg>
          </button>
          <a id="paper-open" class="paper-tool" title={t.paperOpen} aria-label={t.paperOpen} hidden>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
            </svg>
          </a>
          <a id="paper-download" class="paper-tool" title={t.paperDownload} aria-label={t.paperDownload} download>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
            </svg>
          </a>
          <button type="button" id="paper-close" class="paper-tool" title={t.paperClose} aria-label={t.paperClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <iframe id="paper-frame" sandbox={SANDBOX_FLAGS} title={t.paper} />
        <p id="paper-note" class="paper-note" role="status" hidden />
        <div id="paper-resize" class="paper-resize" aria-hidden="true" />
      </section>
      <div id="paper-drop" class="paper-drop" aria-hidden="true" hidden>
        <div class="zone left" />
        <div class="zone right" />
        <div class="zone float" />
      </div>
      <div id="paper-ghost" class="paper-ghost" aria-hidden="true" hidden />
    </>
  );
}

/**
 * The frame's area is a row: the page, the line, the paper (or the paper first, docked on the
 * left). Floating, the paper is out of the row, over the page.
 */
export const PAPER_STYLES = `
.paper[hidden], .paper-split[hidden], .paper-drop[hidden], .paper-ghost[hidden], .paper-note[hidden], .paper-tool[hidden] { display: none !important; }
.frame-area { flex: 1; display: flex; min-height: 0; position: relative; }
.frame-area > #frame { order: 2; }
.paper { order: 4; position: relative; box-sizing: border-box; display: flex; flex-direction: column; min-width: 0; background: var(--surface); }
.paper-note { position: absolute; top: 36px; left: 0; right: 0; margin: 0; padding: var(--space-6) var(--space-4); text-align: center; color: var(--text-2); background: var(--surface); }
.paper > iframe { flex: 1; min-height: 0; }
.paper-bar { flex: none; display: flex; align-items: center; gap: 2px; height: 36px; padding: 0 var(--space-1) 0 var(--space-3); background: var(--surface-2); border-bottom: 1px solid var(--border); cursor: grab; user-select: none; -webkit-user-select: none; touch-action: none; }
.frame-area.paper-dragging .paper-bar { cursor: grabbing; }
.paper-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-sm); font-weight: 600; color: var(--text); }
.paper-tool { flex: none; display: inline-grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: var(--radius-sm); background: none; color: var(--text-2); cursor: pointer; }
.paper-tool:hover { background: var(--surface); color: var(--text); text-decoration: none; }
.paper-tool[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
.paper-split { order: 3; flex: none; width: 6px; cursor: col-resize; background: var(--border); touch-action: none; }
.paper-split:hover, .paper-split:focus-visible, .frame-area.paper-dragging .paper-split { background: var(--accent); outline: none; }
.frame-area.paper-left .paper, .frame-area.paper-right .paper { flex: none; width: var(--paper-share, 45%); }
.frame-area.paper-left .paper { order: 1; }
.frame-area.paper-left .paper-split { order: 2; }
.frame-area.paper-left > #frame { order: 3; }
.frame-area.paper-float .paper { position: absolute; z-index: 3; border: 1px solid var(--border-strong); border-radius: var(--radius); overflow: hidden; box-shadow: 0 10px 32px rgba(0, 0, 0, 0.22); }
.frame-area.paper-dragging iframe { pointer-events: none; }
.paper-resize { display: none; position: absolute; right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize; touch-action: none; background: linear-gradient(135deg, transparent 55%, var(--border-strong) 55% 62%, transparent 62% 74%, var(--border-strong) 74% 81%, transparent 81%); }
.frame-area.paper-float .paper-resize { display: block; }
.paper-drop { position: absolute; inset: 0; z-index: 2; pointer-events: none; }
.paper-drop .zone { box-sizing: border-box; position: absolute; top: var(--space-2); bottom: var(--space-2); width: calc(var(--paper-share, 45%) - var(--space-2)); border: 2px dashed var(--accent); border-radius: var(--radius); background: color-mix(in srgb, var(--accent) 12%, transparent); opacity: 0; transition: opacity 0.12s; }
.paper-drop .zone.left { left: var(--space-2); }
.paper-drop .zone.right { right: var(--space-2); }
.paper-drop .zone.float { bottom: auto; }
.paper-drop[data-side="left"] .zone.left, .paper-drop[data-side="right"] .zone.right, .paper-drop[data-side="float"] .zone.float { opacity: 1; }
.paper-ghost { position: fixed; z-index: 70; pointer-events: none; max-width: 260px; padding: 3px var(--space-3); border-radius: 999px; background: var(--accent); color: var(--accent-text); font-size: var(--text-sm); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.22); }
/* The menus (.panel, z-index 5) stay over the floating paper (3). The "Comment on the selection"
   button moves left of the paper when the paper is at the top right (--paper-cover, set by the script). */
.sel-btn { right: calc(16px + var(--paper-cover, 0px)); }
body.with-comments .sel-btn { right: max(356px, calc(16px + var(--paper-cover, 0px))); }
@media (max-width: 640px) { body.with-comments .sel-btn { right: 16px; } }
@media (max-width: 720px) {
  .frame-area .paper { position: fixed !important; inset: 0 !important; width: auto !important; height: auto !important; z-index: 60; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; }
  .paper-bar { height: 44px; cursor: default; }
  #paper-left, #paper-right, .paper-resize, .paper-split { display: none !important; }
}
`;
