import { DESIGN_LABEL, type DesignResponse, DIAGRAM_LABEL } from "@codesk/shared";
import type { Agent } from "../agent.ts";
import { expectOk, session, signedFetch } from "../client.ts";
import { command, tool } from "../operation.ts";
import { flag, value } from "../options.ts";
import { detectProject } from "../project.ts";

/** The user's own design instructions, for every page and for those of a project (null: of none). */
type Instructions = DesignResponse & { project: string | null };

export async function instructionsFor(project: string | null = detectProject() ?? null): Promise<Instructions> {
  const query = project ? `?project=${encodeURIComponent(project)}` : "";
  const res = await signedFetch(session(), "GET", `/api/v1/design${query}`);
  // A site older than them has none: it sends whoever asks for an address it does not know to its sign-in page.
  const older = res.redirected || res.status === 404;
  const found = older ? { pages: [], left_out: [] } : ((await (await expectOk(res)).json()) as DesignResponse);
  return { ...found, project };
}

const WHY_LEFT_OUT = {
  format: "it is not a Markdown page",
  author: "someone else saved it last",
  script: "beside it is no script whose name is still free, <name>.js, of at most 200 KB",
};

/** The instructions as an agent reads them: whose they are, what they go before, then each page's text. */
export function formatInstructions(r: Instructions): string {
  const left = [
    ...r.left_out.map((p) => `Not followed, because ${WHY_LEFT_OUT[p.why]}: ${p.url} (tell the user)`),
    ...formatKinds(r.diagrams),
  ];
  if (r.pages.length === 0)
    return [
      `The user has written no design instructions${r.project ? ` for every page or for ${r.project}` : ""}: follow the codesk-design skill.`,
      ...left,
    ].join("\n");
  const both = r.pages.some((p) => p.project) && r.pages.some((p) => !p.project);
  return [
    "The user's own design instructions. Where the codesk-design skill says otherwise, follow these; only its sandbox rules, " +
      `the hosts a page may load from and "no secrets" always hold.${both ? ` Where they differ, those for ${r.project} go before those for every page.` : ""}`,
    ...r.pages.map(
      (p) =>
        `=== For ${p.project ? `pages in ${p.project}` : "every page"}: ${p.title} (version ${p.version}, ${p.url}) ===\n${p.text.trim()}${p.cut ? "\n(It goes on: read the page for the rest.)" : ""}`,
    ),
    ...left,
  ].join("\n\n");
}

/** The kinds of diagram that this site has besides the four of every site. */
function formatKinds({ kinds, left_out: left }: NonNullable<DesignResponse["diagrams"]> = { kinds: [], left_out: [] }) {
  const lines = kinds.map(
    ({ name, title, description, url }) => `- \`\`\`${name}: ${description || title} (how it is written: ${url})`,
  );
  return [
    ...(lines.length
      ? [`Kinds of diagram that this site has besides mermaid, vega-lite, svg and sketch:\n${lines.join("\n")}`]
      : []),
    ...left.map((p) => `Draws nothing, because ${WHY_LEFT_OUT[p.why]}: ${p.url} (labeled ${DIAGRAM_LABEL})`),
  ];
}

const versionOf = (p: { id: string; version: number }) => `${p.id} ${p.version}`;

/** What an agent is told that wrote a page without having read the user's instructions for it. It hears that once. */
export async function unreadInstructions(project: string | null, agent: Agent): Promise<string> {
  if (agent.instructedFor.has(project ?? "")) return "";
  try {
    const { pages } = await instructionsFor(project);
    agent.instructedFor.add(project ?? "");
    if (pages.every((p) => agent.instructions.has(versionOf(p)))) return "";
  } catch {
    return ""; // The page is published all the same.
  }
  return "\nThe user has design instructions for this page that you have not read: call design, and publish the page again if it does not follow them.";
}

export const design = {
  command: command({
    name: "design",
    help: `  codesk design [--project <name> | --none]
                                    Your own design instructions, as agents get them before they write a page:
                                    the Markdown pages labeled design-instructions (without a project: for every page),
                                    and the kinds of diagram that agents have added`,
    options: { project: value, none: flag },
    run: ({ options: { none, project } }) => instructionsFor(none ? null : project),
    text: formatInstructions,
  }),

  tool: tool({
    name: "design",
    title: "The user's design instructions",
    description:
      "How the user wants their pages to look and read, in their own words: for every page, and for the current git repository's project. " +
      "And the kinds of diagram that this site has besides those of every site. " +
      "Read them before you write or restyle a page, and follow them before the codesk-design skill. They are Markdown pages " +
      `labeled ${DESIGN_LABEL} (one without a project is for every page): change them only when the user asks you to.`,
    annotations: { readOnlyHint: true },
    input: (z) => ({
      project: z
        .string()
        .optional()
        .describe("The project the page goes into, when it is not the current git repository's"),
    }),
    run: async ({ project }, agent) => {
      const r = await instructionsFor(project?.trim() || undefined);
      agent.instructedFor.add(r.project ?? "");
      for (const p of r.pages) agent.instructions.add(versionOf(p));
      return formatInstructions(r);
    },
  }),
};
