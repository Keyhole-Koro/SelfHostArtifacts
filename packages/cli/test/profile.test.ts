import { execFileSync } from "node:child_process";
import fs, {
  chmodSync,
  closeSync,
  constants,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, mock } from "@artifact/testing";
import { writePrivateFile } from "../src/profile.ts";

/** The permission bits a file had each time node:fs wrote into it (undefined: it did not exist yet). */
const modesWhenWritten: (number | undefined)[] = [];
/** What fchmod answers instead of doing its work. */
const refusal = { code: "" };

const real = { ...fs };
function record(target: fs.PathOrFileDescriptor): void {
  let mode: number | undefined;
  try {
    mode = (typeof target === "number" ? real.fstatSync(target) : real.statSync(target)).mode & 0o777;
  } catch {
    mode = undefined;
  }
  modesWhenWritten.push(mode);
}
mock.method(fs, "writeFileSync", ((file, ...rest) => {
  record(file);
  real.writeFileSync(file, ...rest);
}) as typeof fs.writeFileSync);
mock.method(fs, "writeSync", ((fd: number, ...rest: unknown[]) => {
  record(fd);
  return (real.writeSync as (fd: number, ...rest: unknown[]) => number)(fd, ...rest);
}) as typeof fs.writeSync);
mock.method(fs, "fchmodSync", ((fd, mode) => {
  if (refusal.code) throw Object.assign(new Error(`${refusal.code}: refused, fchmod`), { code: refusal.code });
  real.fchmodSync(fd, mode);
}) as typeof fs.fchmodSync);
syncBuiltinESMExports(); // so that `import { writeFileSync } from "node:fs"` gets these too

let work: string;
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "artifact-profile-test-"));
  refusal.code = "";
});

describe("private files", { skip: process.platform === "win32" }, () => {
  it("creates a new file 0600 in new 0700 directories", () => {
    const path = join(work, "a", "b", "key.pem");
    writePrivateFile(path, "secret\n");
    expect(readFileSync(path, "utf8")).toBe("secret\n");
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(join(work, "a")).mode & 0o777).toBe(0o700);
    expect(statSync(join(work, "a", "b")).mode & 0o777).toBe(0o700);
  });

  it("replaces a longer existing 0644 file exactly, and leaves it 0600", () => {
    const path = join(work, ".env");
    writeFileSync(path, "OLD_TOKEN=a-much-longer-value-that-must-not-survive\nOTHER=1\n");
    chmodSync(path, 0o644);
    writePrivateFile(path, "TOKEN=new\n");
    expect(readFileSync(path, "utf8")).toBe("TOKEN=new\n");
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });

  it("makes an existing 0644 file 0600 before the secret goes in", () => {
    const path = join(work, ".env");
    writeFileSync(path, "OLD=1\n");
    chmodSync(path, 0o644);
    modesWhenWritten.length = 0;
    writePrivateFile(path, "TOKEN=new\n");
    expect(modesWhenWritten.length).toBeGreaterThan(0);
    expect(modesWhenWritten.map((mode) => mode?.toString(8))).toEqual(modesWhenWritten.map(() => "600"));
  });

  it("writes into a FIFO, which cannot be truncated (like --out /dev/stdout or >(cmd))", () => {
    const fifo = join(work, "out.fifo");
    execFileSync("mkfifo", [fifo]);
    // A non-blocking reader is open first, so opening the writing end does not wait for one.
    const reader = openSync(fifo, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      // macOS answers EINVAL when the mode of a pipe is to be changed.
      for (const code of ["", "EINVAL"]) {
        refusal.code = code;
        writePrivateFile(fifo, "TOKEN=x\n");
        const buffer = Buffer.alloc(64);
        const read = readSync(reader, buffer, 0, buffer.length, null);
        expect(buffer.subarray(0, read).toString("utf8")).toBe("TOKEN=x\n");
      }
    } finally {
      closeSync(reader);
    }
  });

  it("writes nothing into a file that it cannot make private", () => {
    const path = join(work, ".env");
    writeFileSync(path, "OLD=1\n");
    for (const code of ["EPERM", "EINVAL"]) {
      refusal.code = code;
      expect(() => writePrivateFile(path, "TOKEN=new\n")).toThrow(code);
    }
    expect(readFileSync(path, "utf8")).toBe("OLD=1\n");
  });
});
