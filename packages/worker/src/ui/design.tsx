import { DESIGN_TEMPLATE, type DesignPage } from "../pages/design.ts";
import { CsrfField } from "./layout.tsx";
import { Time } from "./time.tsx";

/** The pages with the owner's design instructions: what each is for, and why one does not count. */
export function DesignRows(props: { pages: DesignPage[] }) {
  return (
    <ul class="rows">
      {props.pages.length === 0 && (
        <li class="empty">None yet: agents follow the design skill that comes with artifact.</li>
      )}
      {props.pages.map((page) => (
        <li>
          <div class="main">
            <a class="title" href={`/a/${page.id}`}>
              {page.title}
            </a>{" "}
            <span class="badge">{page.project ?? "Every page"}</span>{" "}
            {page.unused && <span class="badge warn">Not followed</span>}
            <div class="desc">
              {page.unused === "format" ? (
                "Agents follow Markdown pages only. Write it as one."
              ) : page.unused === "author" ? (
                `${page.by} saved it last. Read it, and save it yourself if agents should follow it.`
              ) : (
                <>
                  Version {page.version}, saved <Time iso={page.updated_at} />
                </>
              )}
            </div>
          </div>
          <div class="side">
            <a class="button" href={`/a/${page.id}/edit`}>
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
  const [first, ...more] = props.projects;
  if (first === undefined) return null;
  return (
    <form method="post" action="/new" class="field-row" style="align-items:center;margin-top:var(--space-3)">
      <CsrfField token={props.csrf} />
      <input type="hidden" name="template" value={DESIGN_TEMPLATE.id} />
      <input type="hidden" name="title" value={DESIGN_TEMPLATE.name} />
      <input type="hidden" name="parent" value="-" />
      {more.length > 0 ? (
        <select name="project" aria-label="Which pages the instructions are for">
          {props.projects.map((project) => (
            <option value={project ?? ""}>{project ?? "Every page"}</option>
          ))}
        </select>
      ) : (
        <input type="hidden" name="project" value={first ?? ""} />
      )}
      <button type="submit">
        {more.length > 0 ? "Write instructions" : `Write instructions for ${first ?? "every page"}`}
      </button>
    </form>
  );
}
