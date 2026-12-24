import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { HELP, helpFor } from "../src/help.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

let f: CliFixture;
beforeEach(async () => {
  f = await cliFixture();
});
afterEach(() => f.close());

describe("asking a command for help", () => {
  it("prints the part about it and does nothing else, wherever the word stands", async () => {
    const url = `${f.origin}/a/x7k2m9q4p1r8t3v6`;
    const asked: [args: string[], line: string][] = [
      [["delete", url, "--help"], "  artifact delete <url> "],
      [["delete", "-h", url], "  artifact delete <url> "],
      [["--help", "--profile", "default", "delete", url], "  artifact delete <url> "],
      [["vault", "destroy", "demo-prod", "API_KEY", "--help"], "  artifact vault destroy <collection> <name> "],
      [
        ["vault", "destroy", "demo-prod", "API_KEY", "--version", "--help"],
        "  artifact vault destroy <collection> <name> ",
      ],
      [["vault", "push", "demo-prod", "-h"], "  artifact vault push <collection> "],
      [["secret", "delete", "x7k2m9q4p1r8t3v6", "--help"], "  artifact secret delete <id> "],
      [["issue", "close", "APP-1", "--help"], "  artifact issue done <key> "],
      [["issue", "APP-1", "-h", "--state", "done"], "  artifact issue <key> "],
      [["publish", "missing.html", "--no-such-option", "--help"], "  artifact publish <file.html|dir> "],
    ];
    const ran = await Promise.all(asked.map(([args]) => f.run(args)));
    expect(f.requests).toEqual([]);
    ran.forEach((r, i) => {
      const [args, line] = asked[i]!;
      expect(r, args.join(" ")).toMatchObject({ code: 0, stderr: "" });
      expect(r.stdout.split("\n").filter((l) => l.startsWith("  artifact "))).toEqual([expect.stringContaining(line)]);
      expect(r.stdout).toContain("\nOptions\n  --profile <name> ");
    });
  });

  it("leaves what stands after -- to the command that gets it", async () => {
    const r = await f.run([
      "vault",
      "use",
      "demo-prod",
      "API_KEY",
      "--run",
      "--",
      "gh",
      "secret",
      "set",
      "API_KEY",
      "--repo",
      "owner/repo",
      "--help",
    ]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('--help is not allowed in "gh secret set"');
  });
});

describe("the part of the help about a command", () => {
  const commands = (text: string) => text.split("\n").flatMap((l) => /^ {2}artifact (.*?)( {2,}|$)/.exec(l)?.[1] ?? []);

  it("is all of its lines, by every name that it has", () => {
    expect(commands(helpFor(["move"]))).toEqual([
      "move <url> <project>",
      "move <url> --parent <url|top> [--position n]",
    ]);
    expect(commands(helpFor(["status", "https://artifacts.example.com/a/x7k2m9q4p1r8t3v6"]))).toEqual([
      "status",
      "status <url>",
    ]);
    expect(commands(helpFor(["vault", "target", "list", "demo-prod"]))).toEqual([
      "vault target remove|list <collection> <name> [<address|id>]",
    ]);
    expect(commands(helpFor(["issues", "ls"]))).toEqual(commands(helpFor(["issue", "list"])));
    expect(commands(helpFor(["issue", "APP-12"]))).toEqual(["issue <key> [--all] [--pictures]"]);
    expect(helpFor(["publish"])).toContain("--prune                       For a set:");
  });

  it("is that of the commands under it when it has several, and all of the help when there is none", () => {
    const vault = commands(helpFor(["vault"]));
    expect(vault.length).toBeGreaterThan(15);
    expect(vault.filter((c) => !c.startsWith("vault "))).toEqual([]);
    expect(commands(helpFor(["vault", "nonsense"]))).toEqual(vault);
    expect(commands(helpFor(["issue"])).length).toBeGreaterThan(10);
    expect(helpFor([])).toBe(HELP);
    expect(helpFor(["nonsense"])).toBe(HELP);
  });
});
