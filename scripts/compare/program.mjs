// Poses as gh, gcloud and the other programs that the command line starts: node program.mjs <folder> <name> <arguments…>
// It writes down what it is asked for, where, and what is piped into it, and says what the session has put into says.json.

import { appendFileSync, readFileSync } from "node:fs";

const [folder, ...words] = process.argv.slice(2);
const asked = words.join(" ");
const input = readFileSync(0, "utf8");
appendFileSync(`${folder}/asked`, `${JSON.stringify({ asked, at: process.cwd(), input })}\n`);
const says = Object.entries(JSON.parse(readFileSync(`${folder}/says.json`, "utf8")));
const answer = says.findLast(([start]) => asked.startsWith(start))?.[1] ?? {
  err: "The session has no answer to this.",
  code: 1,
};
const { out = "", err = "", code = 0 } = typeof answer === "string" ? { out: answer } : answer;
process.stdout.write(out);
process.stderr.write(err);
process.exitCode = code;
