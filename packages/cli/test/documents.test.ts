import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "@codesk/testing";

const ROOT = join(import.meta.dirname, "../../..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const documentsIn = (folder: string) =>
  readdirSync(join(ROOT, folder))
    .filter((name) => name.endsWith(".md"))
    .map((name) => join(folder, name));
const DOCUMENTS = ["", "docs", "packages/cli"].flatMap(documentsIn);

/** What stands in a block of code, which ends at a fence as long as its first one. */
const FENCED = /^(`{3,})[\s\S]*?^\1$/gm;

/** The names that GitHub gives the headings of a document. */
const anchors = (text: string) =>
  [...text.replace(FENCED, "").matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
    heading!
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replaceAll(" ", "-"),
  );

describe("the documents", () => {
  it("lead somewhere with every link", () => {
    const broken = DOCUMENTS.flatMap((document) => {
      const prose = read(document)
        .replace(FENCED, "")
        .replace(/`[^`\n]*`/g, "");
      return [...prose.matchAll(/\]\((?!https?:)([^)#\s]*)#?([^)\s]*)\)/g)]
        .filter(([, path, anchor]) => {
          const file = path ? join(dirname(document), path) : document;
          return !existsSync(join(ROOT, file)) || (anchor && !anchors(read(file)).includes(anchor));
        })
        .map(([link]) => `${document}: ${link}`);
    });
    expect(broken).toEqual([]);
  });

  it("name scripts that the root of the repository has", () => {
    const { scripts } = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    const named = DOCUMENTS.flatMap((document) =>
      [...read(document).matchAll(/pnpm run ([\w:-]+)/g)].map(([, name]) => name!),
    );
    expect(named).toContain("deploy");
    expect(named.filter((name) => !scripts[name])).toEqual([]);
  });

  it("say first what is new in the version that the command has", () => {
    const { version } = JSON.parse(read("packages/cli/package.json")) as { version: string };
    expect(/^## (\S+)/m.exec(read("CHANGELOG.md"))?.[1]).toBe(version);
  });
});
