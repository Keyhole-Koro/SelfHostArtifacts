import { DESIGN_TEMPLATE, type DesignPage } from "../pages/design.ts";
import { CsrfField, Time } from "./layout.tsx";

/** The pages with the owner's design instructions: what each is for, and why one does not count. */
export function DesignRows(props: { pages: DesignPage[] }) {
  return (
    <ul class="rows">
      {props.pages.length === 0 && (
        <li class="empty">None yet: agents follow the design skill that comes with artifact.</li>
      )}
      {props.pages.map((p) => (
        <li>
          <div class="main">
            <a class="title" href={`/a/${p.id}`}>
              {p.title}
            </a>{" "}
            <span class="badge">{p.project ?? "Every page"}</span>{" "}
            {p.unused && <span class="badge warn">Not followed</span>}
            <div class="desc">
              {p.unused === "format" ? (
                "Agents follow Markdown pages only. Write it as one."
              ) : p.unused === "author" ? (
                `${p.by} saved it last. Read it, and save it yourself if agents should follow it.`
              ) : (
                <>
                  Version {p.version}, saved <Time iso={p.updated_at} />
                </>
              )}
            </div>
          </div>
          <div class="side">
            <a class="button" href={`/a/${p.id}/edit`}>
              Edit
            </a>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Begins a page of instructions, for every page (null) or a project's. */
export function WriteDesign(props: { csrf: string; projects: (string | null)[] }) {
  const { projects } = props;
  if (projects.length === 0) return null;
  const only = projects.length === 1 ? projects[0]! : undefined;
  return (
    <form method="post" action="/new" class="field-row" style="align-items:center;margin-top:var(--space-3)">
      <CsrfField token={props.csrf} />
      <input type="hidden" name="template" value={DESIGN_TEMPLATE.id} />
      <input type="hidden" name="title" value={DESIGN_TEMPLATE.name} />
      <input type="hidden" name="parent" value="-" />
      {projects.length === 1 ? (
        <input type="hidden" name="project" value={only ?? ""} />
      ) : (
        <select name="project" aria-label="Which pages the instructions are for">
          {projects.map((p) => (
            <option value={p ?? ""}>{p ?? "Every page"}</option>
          ))}
        </select>
      )}
      <button type="submit">
        {projects.length > 1
          ? "Write instructions"
          : only
            ? `Write instructions for ${only}`
            : "Write instructions for every page"}
      </button>
    </form>
  );
}
