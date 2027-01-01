// Makes dist/index.js, which wrangler deploys and `wrangler dev` runs: our own sources in one file, with what runs in the
// browser as text (scripts/browser-scripts.mjs). wrangler runs this by itself (see [build] in wrangler.toml), and adds the
// packages that we use.
import { build } from "esbuild";
import { browserScripts } from "./scripts/browser-scripts.mjs";

await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ["src/index.ts"],
  tsconfig: "src/tsconfig.json",
  outfile: "dist/index.js",
  bundle: true,
  packages: "external",
  format: "esm",
  platform: "neutral",
  target: "es2024",
  sourcemap: true,
  logLevel: "warning",
  plugins: [browserScripts],
});
