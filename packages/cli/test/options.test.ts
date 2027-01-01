import { afterEach, beforeEach, describe, expect, it } from "@codesk/testing";
import { helpOn, readLine, SECTIONS } from "../src/commands.ts";
import { numberOf } from "../src/options.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/** The options of a command line, which is not run; throws what the person would be told. */
const read = (args: string[]) => readLine(args).line.options;

/** Whether an option has a value the help says to people; here Node says so. */
function accepts(words: string[], option: string) {
  try {
    read([...words, `${option}=1`]);
  } catch (e) {
    if (!(e as Error).message.includes(`'${option}' does not take an argument`)) throw e;
    read([...words, option]);
  }
}

const optionsIn = (help: string) => [...new Set(help.match(/(?<![\w-])--[a-z][a-z-]*/g))];
/**
 * Every command, with as many words as it needs, and the options that its lines in the help name. Not those of the last
 * section: they name --help and --version, which ask for the same.
 */
const commands = SECTIONS.slice(0, -1)
  .flatMap((s) => s.commands)
  .map(({ name, words: [least] = [0], help, options = {} }) => ({
    name,
    words: [...name.split(" "), ...Array<string>(least).fill("x")],
    options: optionsIn(help),
    takes: Object.keys(options).map((option) => `--${option}`),
  }));

describe("an option that one command takes several times and others once", () => {
  it("is a list for the one, and for the others a value that is given once", () => {
    expect(read(["issue", "next", "--project", "Deck"])["project"]).toEqual(["Deck"]);
    expect(read(["issue", "next", "--project", "Deck", "--project", "Pier"])["project"]).toEqual(["Deck", "Pier"]);
    expect(read(["issue", "list", "--project", "Deck"])["project"]).toBe("Deck");
    expect(() => read(["issue", "list", "--project", "Deck", "--project", "Pier"])).toThrow("--project is there twice");
  });
});

describe("the options in the help", () => {
  for (const { name, words, options } of commands)
    it(`are all taken by codesk ${name}`, () => {
      for (const option of [...options, "--profile", "--json"])
        expect(() => accepts(words, option), option).not.toThrow();
    });

  it("are found by this test", () => {
    const of = (command: string) => commands.filter((c) => c.name.startsWith(command)).flatMap((c) => c.options);
    expect(commands.length).toBeGreaterThan(60);
    expect(of("vault push")).toEqual(["--dry-run", "--force", "--only", "--no-verify"]);
    expect(of("publish")).toContain("--prune");
    expect(of("issue edit")).toContain("--duplicate-of");
  });

  it("are all that a command takes, but for other ways to write what stands there", () => {
    // They stand for the words of the command, or for an option of which the help tells.
    const other: Record<string, string[]> = {
      move: ["--project"],
      "issue list": ["--all", "--labels"],
      "issue new": ["--title", "--label", "--add-label"],
      "issue comment": ["--body"],
      "issue ask": ["--body"],
      "issue answer": ["--body"],
    };
    const last = optionsIn(helpOn([]).split("\nOptions\n")[1]!);
    const edit = commands.find((c) => c.name === "issue edit")!.options;
    for (const { name, options, takes } of commands) {
      // The help says of these two that they take what `issue edit` takes.
      const named = [...options, ...last, ...(name === "issue start" || name === "issue done" ? edit : [])];
      expect(
        takes.filter((option) => !named.includes(option)),
        name,
      ).toEqual(other[name] ?? []);
    }
  });

  it("of its last section are taken by the commands that it names", () => {
    expect(helpOn([])).toContain("--agent <a,b>      Limit setup/install-skills/uninstall to");
    expect(helpOn([])).toContain("--browser <name>   Browser for login and open:");
    expect(helpOn([])).toContain("--name <name>      What setup and login call");
    for (const command of ["setup", "install-skills", "uninstall"]) accepts([command], "--agent");
    for (const command of ["setup", "login"]) accepts([command], "--name");
    for (const command of ["setup", "login", "open"])
      for (const option of ["--browser", "--no-browser"]) accepts([command], option);
  });
});

describe("an option", () => {
  it("may stand before the command as well as after it", () => {
    const lines: [args: string[], command: string, options: object][] = [
      [["--project", "Deck", "issue", "list"], "issue list", { project: "Deck" }],
      [["--json", "--project", "Deck", "issues"], "issue list", { json: true, project: "Deck" }],
      [["--profile", "work", "issue", "--state", "done", "edit", "APP-1"], "issue edit", { state: "done" }],
      [["--limit", "3", "list", "--project", "Deck"], "list", { limit: "3", project: "Deck" }],
      [["--profile", "work", "vault", "--json", "target", "list", "demo", "KEY"], "vault target list", { json: true }],
    ];
    for (const [args, name, options] of lines) {
      const { command, line } = readLine(args);
      expect(command.name, args.join(" ")).toBe(name);
      expect(line.options, args.join(" ")).toMatchObject(options);
    }
  });
});

/** What a person is told about a command line. */
function told(args: string[]): string {
  try {
    read(args);
  } catch (e) {
    return (e as Error).message;
  }
  return "nothing";
}

describe("a command line with a mistake", () => {
  let f: CliFixture;
  beforeEach(async () => {
    f = await cliFixture();
  });
  afterEach(() => f.close());

  it("is refused in one line, before anything happens", async () => {
    const wrong: [args: string[], told: string][] = [
      [
        ["vault", "import", "demo", "API_KEY", "gcp://demo-project/api-key", "--dry-run"],
        "`codesk vault import` does not take --dry-run: it takes --description, --used-by.",
      ],
      [
        ["vault", "push", "demo", "--only", "gpc"],
        '"gpc" is not a kind of target. The kinds are gcp, circleci, github, wrangler, envfile.',
      ],
      [["vault", "destroy", "demo", "API_KEY", "--version", ""], "--version needs a value."],
      [
        ["vault", "destroy", "demo", "API_KEY", "3"],
        "`codesk vault destroy` takes 2 words after it, not 3. `codesk vault destroy --help` shows which.",
      ],
      [["list", "--limit", "x"], "--limit takes a number."],
      [
        ["issue", "done", "APP-1", "--dry-run"],
        "`codesk issue done` does not take --dry-run: it takes --title, --body,",
      ],
    ];
    const ran = await Promise.all(wrong.map(([args]) => f.run(args)));
    expect(f.requests).toEqual([]);
    ran.forEach((r, i) => {
      const [args, told] = wrong[i]!;
      expect(r, args.join(" ")).toMatchObject({ code: 1, stdout: "" });
      expect(r.stderr.trim().split("\n"), args.join(" ")).toEqual([expect.stringContaining(told)]);
    });
  });

  it("names the option or what is wrong with it", () => {
    const url = "https://codesk.example.com/a/x7k2m9q4p1r8t3v6";
    expect(told(["delete", url, "--dry-run"])).toBe("`codesk delete` does not take --dry-run: it takes none.");
    expect(told(["delete", url, url])).toBe(
      "`codesk delete` takes one word after it, not 2. `codesk delete --help` shows which.",
    );
    expect(told(["list", "Deck"])).toBe(
      "`codesk list` takes no word after it, not 1. `codesk list --help` shows which.",
    );
    expect(told(["--profile", "", "delete", url])).toBe("--profile needs a value.");
    expect(told(["delete", url, "--profile", "default", "--profile", "work"])).toBe(
      "--profile is there twice; give it once.",
    );
    expect(told(["publish", "page.html", "--url", " "])).toBe("--url needs a value.");
    // A page in no project, whatever the repository; a list or a design needs --none for it.
    expect(told(["publish", "page.html", "--project", ""])).toBe("nothing");
    expect(told(["list", "--project", ""])).toBe("--project needs a value.");
    expect(told(["publish", "page.html", "--file", "a=b", "--file", "c=d"])).toBe("nothing");
    expect(told(["list", "--limit"])).toBe("Option '--limit <value>' argument missing");
    expect(told(["list", "--project", "--none"])).toMatch(/^Option '--project' argument is ambiguous\. [^\n]+$/);
    expect(told(["list", "--no-such-option"])).toMatch(/^Unknown option '--no-such-option'[^\n]+$/);
    expect(told(["issue", "edit", "APP-1", "--title", ""])).toBe("--title needs a value.");
    // The text may be a value that belongs in a file, so it is not repeated.
    expect(told(["vault", "put", "demo", "API_KEY", "s3cret"])).toBe(
      "`codesk vault put` takes 2 words after it, not 3. `codesk vault put --help` shows which.",
    );
  });

  it("that ends before the command is named says what may come next", () => {
    const secret = "Usage: codesk secret share|request|status|send|delete. Run `codesk help`.";
    const target = "Usage: codesk vault target add|remove|list <collection> <name> …";
    const lines: [args: string[], told: string][] = [
      [["secret"], secret],
      [["--json", "secret"], secret],
      [["secret", "steal"], secret],
      [
        ["vault"],
        "Usage: codesk vault init|key|devices|create|list|show|put|use|ledger|grant|revoke|rotate|destroy|recover|target|status|push|import. Run `codesk help`.",
      ],
      [["vault", "target"], target],
      [["vault", "target", "move", "demo"], target],
      [["vault create", "demo"], 'Unknown command "vault create". Run `codesk help`.'],
    ];
    for (const [args, says] of lines) expect(told(args), args.join(" ")).toBe(says);
  });

  it("takes only whole numbers from 1 where a number belongs", () => {
    for (const wrong of ["0", "-1", "1.5", "x", "3 pages", ""])
      expect(() => numberOf(wrong, "limit"), wrong).toThrow("--limit takes a number.");
    expect(numberOf("30", "limit")).toBe(30);
    expect(numberOf(undefined, "limit")).toBeUndefined();
  });

  it("may leave a value empty where that takes something away", () => {
    expect(read(["publish", "page.html", "--labels", "", "--description", ""])).toMatchObject({
      labels: "",
      description: "",
    });
    expect(read(["vault", "ledger", "demo", "API_KEY", "--used-by", ""])).toMatchObject({ "used-by": "" });
    expect(read(["issue", "edit", "APP-1", "--labels", "", "--body", ""])).toMatchObject({
      labels: [""],
      body: "",
    });
  });
});
