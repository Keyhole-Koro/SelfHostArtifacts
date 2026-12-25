import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "@artifact/testing";
import { filesOf, onPath, runProgram, windowsCommand } from "../src/program.ts";

/** How the tools are found and started on Windows. This is as far as it can be tried without one. */
const PATH = 'relative;;.;C:\\Program Files\\Cloud SDK\\bin;C:\\npm;"C:\\GitHub CLI"';
const FILES = [
  "C:\\Program Files\\Cloud SDK\\bin\\gcloud", // for other shells
  "C:\\Program Files\\Cloud SDK\\bin\\gcloud.cmd",
  "C:\\npm\\wrangler",
  "C:\\npm\\wrangler.cmd",
  "C:\\GitHub CLI\\gh.exe",
  "C:\\tools\\my-gcloud.bat",
  // What a project brings along.
  "gh.exe",
  "wrangler.cmd",
  "relative\\gcloud.cmd",
];
const command = (bin: string, ...args: string[]) => windowsCommand(bin, args, PATH, (file) => FILES.includes(file));

describe("a tool on Windows", () => {
  it("that is a program is started as it is", () => {
    expect(command("gh", "secret", "set", "KEY", "--env", 'any "thing"')).toEqual({
      command: "C:\\GitHub CLI\\gh.exe",
      args: ["secret", "set", "KEY", "--env", 'any "thing"'],
      shell: false,
    });
  });

  it("that is a batch file is given to cmd.exe as one line, with each word in quotation marks", () => {
    expect(command("gcloud", "secrets", "--format=json[private](payload.data)", "a & b ^ c")).toEqual({
      command:
        '"C:\\Program Files\\Cloud SDK\\bin\\gcloud.cmd" "secrets" "--format=json[private](payload.data)" "a & b ^ c"',
      args: [],
      shell: true,
    });
    expect(command("C:\\tools\\my-gcloud.bat", "x").command).toBe('"C:\\tools\\my-gcloud.bat" "x"');
    expect(command("C:\\tools\\my-gcloud", "x").command).toBe('"C:\\tools\\my-gcloud.bat" "x"');
    expect(command("wrangler", "--config", "C:\\boats\\").command).toBe(
      '"C:\\npm\\wrangler.cmd" "--config" "C:\\boats\\\\"',
    );
  });

  it("that is a batch file is not given what cmd.exe would read as something else", () => {
    for (const word of ['x" & calc & "', "%PATH%", "!PATH!", "x\ncalc", "x\rcalc"])
      expect(() => command("wrangler", "--config", word)).toThrow(/^Could not run wrangler: it is a batch file/);
  });

  it("is not looked for where the command runs, only in the folders of the PATH", () => {
    expect(() => windowsCommand("gh", [], "relative;;.;C:\\npm", (file) => FILES.includes(file))).toThrow(
      "Could not run gh: it is in no folder of the PATH.",
    );
  });
});

describe("a program of this computer", () => {
  const path = process.env["PATH"]!;
  afterEach(() => (process.env["PATH"] = path));

  it("is found where it would be started, as long as it can be", async () => {
    const home = mkdtempSync(join(tmpdir(), "programs-"));
    const at = (folder: string) => join(home, folder, "lantern");
    for (const folder of ["text", "folder", "first", "second"]) mkdirSync(join(home, folder));
    mkdirSync(at("folder"));
    for (const folder of ["text", "first", "second"]) writeFileSync(at(folder), `#!/bin/sh\necho ${folder}\n`);
    for (const folder of ["first", "second"]) chmodSync(at(folder), 0o755);

    process.env["PATH"] = ["text", "folder", "none", "first", "second"].map((folder) => join(home, folder)).join(":");
    expect(filesOf("lantern")).toEqual([at("first"), at("second")]);
    expect((await runProgram("lantern", [])).stdout).toBe("first\n");
    expect(filesOf(at("second"))).toEqual([at("second")]);
    expect([onPath("lantern"), onPath("lighthouse")]).toEqual([true, false]);
    await expect(runProgram("lighthouse", [])).rejects.toThrow(/^Could not run lighthouse: /);
  });
});
