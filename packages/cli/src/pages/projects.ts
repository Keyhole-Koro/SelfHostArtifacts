import type { ProjectListResponse } from "@artifact/shared";
import { session, signedJson } from "../client.ts";
import { command } from "../operation.ts";

export const projects = command({
  name: "projects",
  help: "  artifact projects                 Projects and how many pages each has",
  run: () => signedJson<ProjectListResponse>(session(), "GET", "/api/v1/projects"),
  text: (r) =>
    r.projects.map((p) => `${String(p.count).padStart(4)}  ${p.project ?? "(no project)"}`).join("\n") ||
    "Nothing is published yet.",
});
