/** How two texts are shown against each other, line by line: versions of a page, descriptions of an issue. */
export const DIFF_STYLES = `
.diff-pick { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; margin-bottom: var(--space-4); }
.diff-pick select { font: inherit; padding: 4px var(--space-2); border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); }
.diff { font: var(--text-sm)/1.6 var(--font-sans); border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); overflow: hidden; }
.diff div { padding: 2px var(--space-3); white-space: pre-wrap; word-break: break-word; }
.diff .add { background: color-mix(in srgb, var(--positive, #1a7f37) 12%, var(--surface)); }
.diff .del { background: color-mix(in srgb, var(--negative, #c0362c) 12%, var(--surface)); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--negative, #c0362c) 60%, transparent); }
.diff .add::before { content: "+ "; color: var(--text-2); } .diff .del::before { content: "− "; color: var(--text-2); }
.diff .same { color: var(--text-2); }
.diff .gap { color: var(--text-2); text-align: center; font-size: var(--text-xs); background: var(--surface-2); }
`;
