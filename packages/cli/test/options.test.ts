import { afterEach, beforeEach, describe, expect, it } from "@artifact/testing";
import { parseIssue } from "../src/commands/issue.ts";
import { HELP, helpParts } from "../src/help.ts";
import { numberOf, parseCommand } from "../src/options.ts";
import { type CliFixture, cliFixture } from "./cli-fixture.ts";

/** Reads a command line without running it; throws what the person would be told. */
const read = (args: string[]) => (args[0] === "issue" ? parseIssue(args.slice(1)) : parseCommand(args));

/** Whether an option has a value the help says to people; here Node says so. */
function accepts(words: string[], option: string) {
  try {
    read([...words, `${option}=1`]);
  } catch (e) {
    if (!(e as Error).message.includes(`'${option}' does not take an argument`)) throw e;
    read([...words, option]);
  }
}

/** Every command as the help writes it: `vault target remove|list <collection>` is two. */
const commands = helpParts().flatMap(({ words, text }) =>
  words
    .reduce<string[][]>((all, choices) => all.flatMap((before) => choices.map((w) => [...before, w])), [[]])
    // An issue is shown by its key alone.
    .map((name) => ({
      name: name.map((w) => (w === "<key>" ? "APP-12" : w)),
      options: [...new Set(text.match(/(?<![\w-])--[a-z][a-z-]*/g) ?? [])],
    })),
);

describe("the options in the help", () => {
  for (const { name, options } of commands)
    it(`are all taken by artifact ${name.join(" ")}`, () => {
      for (const option of [...options, "--profile", "--json"])
        expect(() => accepts(name, option), option).not.toThrow();
    });

  it("are found by this test", () => {
    const of = (command: string) =>
      commands.filter((c) => c.name.join(" ").startsWith(command)).flatMap((c) => c.options);
    expect(commands.length).toBeGreaterThan(60);
    expect(of("vault push")).toEqual(["--dry-run", "--force", "--only", "--no-verify"]);
    expect(of("publish")).toContain("--prune");
    expect(of("issue edit")).toContain("--duplicate-of");
  });

  it("of its last section are taken by the commands that it names", () => {
    expect(HELP).toContain("--agent <a,b>      Limit setup/install-skills/uninstall to");
    expect(HELP).toContain("--browser <name>   Browser for login and open:");
    for (const command of ["setup", "install-skills", "uninstall"]) accepts([command], "--agent");
    for (const command of ["setup", "login", "open"])
      for (const option of ["--browser", "--no-browser"]) accepts([command], option);
  });
});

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
        "`artifact vault import` does not take --dry-run: it takes --description, --used-by.",
      ],
      [
        ["vault", "push", "demo", "--only", "gpc"],
        '"gpc" is not a kind of target. The kinds are gcp, circleci, github, wrangler, envfile.',
      ],
      [["vault", "destroy", "demo", "API_KEY", "--version", ""], "--version needs a value."],
      [
        ["vault", "destroy", "demo", "API_KEY", "3"],
        "`artifact vault destroy` takes 2 words after it, not 3. `artifact vault destroy --help` shows which.",
      ],
      [["list", "--limit", "x"], "--limit takes a number."],
      [
        ["issue", "done", "APP-1", "--dry-run"],
        "`artifact issue done` does not take --dry-run: it takes --title, --body,",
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
    const told = (args: string[]) => {
      try {
        read(args);
      } catch (e) {
        return (e as Error).message;
      }
      return "nothing";
    };
    const url = "https://artifacts.example.com/a/x7k2m9q4p1r8t3v6";
    expect(told(["delete", url, "--dry-run"])).toBe("`artifact delete` does not take --dry-run: it takes none.");
    expect(told(["delete", url, url])).toBe(
      "`artifact delete` takes one word after it, not 2. `artifact delete --help` shows which.",
    );
    expect(told(["list", "Deck"])).toBe(
      "`artifact list` takes no word after it, not 1. `artifact list --help` shows which.",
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
      "`artifact vault put` takes 2 words after it, not 3. `artifact vault put --help` shows which.",
    );
  });

  it("takes only whole numbers from 1 where a number belongs", () => {
    for (const wrong of ["0", "-1", "1.5", "x", "3 pages", ""])
      expect(() => numberOf(wrong, "limit"), wrong).toThrow("--limit takes a number.");
    expect(numberOf("30", "limit")).toBe(30);
    expect(numberOf(undefined, "limit")).toBeUndefined();
  });

  it("may leave a value empty where that takes something away", () => {
    expect(read(["publish", "page.html", "--labels", "", "--description", ""]).values).toMatchObject({
      labels: "",
      description: "",
    });
    expect(read(["vault", "ledger", "demo", "API_KEY", "--used-by", ""]).values).toMatchObject({ "used-by": "" });
    expect(read(["issue", "edit", "APP-1", "--labels", "", "--body", ""]).values).toMatchObject({
      labels: [""],
      body: "",
    });
  });
});
