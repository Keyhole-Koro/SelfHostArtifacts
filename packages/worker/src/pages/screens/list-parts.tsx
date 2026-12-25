import { LIST } from "../list-words.tsx";
import { HOME_LABEL, type HomePage } from "../lists.ts";

// What the lists of pages, a project's pages and the feeds have in common.

export const PROJECT_STYLES = `
.label-strip { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-1); margin: 0 0 var(--space-4); }
.label-strip .muted { margin-right: var(--space-1); }
.rows .chip { vertical-align: 1px; }
.up { display: inline-block; font-size: var(--text-sm); color: var(--text-2); margin-bottom: var(--space-2); }
.up:hover { color: var(--text); }
.spaces { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--space-3); margin: 0 0 var(--space-6); }
.space { display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-4); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); color: var(--text); text-decoration: none; min-height: 112px; }
.space:hover { border-color: var(--accent); text-decoration: none; }
.space h2 { font-size: var(--text-md); font-weight: 650; overflow-wrap: anywhere; }
.space p { margin: 0; color: var(--text-2); font-size: var(--text-sm); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.space .meta { margin-top: auto; color: var(--text-2); font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
.space.loose { background: transparent; border-style: dashed; }
.section-title { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); margin: 0 0 var(--space-3); }
.section-title h2 { font-size: var(--text-md); }
.section-title a { font-size: var(--text-sm); }
.more-link { display: inline-block; margin-top: var(--space-4); font-size: var(--text-sm); }
.head-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; margin: 0 0 var(--space-4); }
.head-actions form { margin: 0; }
.head-actions .grow { flex: 1; }
.new-page { margin: 0 0 var(--space-4); }
.new-page > summary { display: inline-flex; list-style: none; cursor: pointer; }
.new-page > summary::-webkit-details-marker { display: none; }
.new-page[open] > summary { margin-bottom: var(--space-3); }
.new-page form { display: grid; gap: var(--space-2); grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; padding: var(--space-4); background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); }
.new-page select { font: inherit; font-size: var(--text-sm); padding: 7px var(--space-2); border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); width: 100%; }
.new-page label { margin: 0; }
@media (max-width: 640px) { .new-page form { grid-template-columns: 1fr; } }
.read-only { margin: 0 0 var(--space-4); color: var(--text-2); font-size: var(--text-sm); }
`;

/** `/?project=<name>` one project's pages; `/?project=` the pages without one. */
export const projectHref = (project: string | null): string => `/?project=${encodeURIComponent(project ?? "")}`;

/** Where a project starts: at its front page, or at the list of its pages. */
export function frontHref(homes: Map<string, HomePage>, project: string | null): string {
  const home = project === null ? undefined : homes.get(project);
  return home ? `/a/${home.id}` : projectHref(project);
}

/** The labels in use, each a link to its pages (in the project, when one is given). */
export function LabelStrip(props: {
  labels: { label: string; count: number }[];
  project?: string | null;
  current?: string;
}) {
  const t = LIST;
  const shown = props.labels.filter((l) => l.label !== HOME_LABEL).sort((a, b) => a.label.localeCompare(b.label));
  if (shown.length === 0) return null;
  const within = props.project === undefined ? "" : `&project=${encodeURIComponent(props.project ?? "")}`;
  return (
    <nav class="label-strip" aria-label={t.labels}>
      <span class="muted small">{t.labels}</span>
      {shown.slice(0, 40).map((l) => (
        <a
          class={`chip${l.label === props.current ? " current" : ""}`}
          href={`/?label=${encodeURIComponent(l.label)}${within}`}
          title={t.labeled(l.label)}
        >
          {l.label} {l.count}
        </a>
      ))}
    </nav>
  );
}
