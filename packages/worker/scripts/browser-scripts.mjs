import { join, resolve } from "node:path";
import { build } from "esbuild";

const ASKED = "?script";

/**
 * What runs in the browser is written in files of its own, `<name>.browser.ts`, and the Worker imports such a file as
 * the text that it serves:
 *
 *     import ui from "./ui.browser.ts?script";
 *
 * This esbuild plugin makes that text: one script without imports. The licence of a library that is in it, a comment that
 * begins with "/*!", is at its end. Whatever bundles the Worker has the plugin: build.mjs beside this folder, and the
 * tests and the comparison in scripts/ at the root.
 */
export const browserScripts = {
  name: "browser scripts",
  setup({ initialOptions: { alias, nodePaths }, onResolve, onLoad }) {
    onResolve({ filter: /\?script$/ }, ({ path, resolveDir }) => ({
      path: join(resolveDir, path.slice(0, -ASKED.length)),
      namespace: "script",
    }));
    onLoad({ filter: /./, namespace: "script" }, async ({ path }) => {
      const { outputFiles, metafile } = await build({
        entryPoints: [path],
        bundle: true,
        write: false,
        metafile: true,
        format: "iife",
        platform: "browser",
        target: "es2022",
        charset: "utf8",
        logLevel: "silent", // the bundle that asked for the script tells its errors
        alias,
        nodePaths,
      });
      const watchFiles = Object.keys(metafile.inputs).map((file) => resolve(file));
      return { contents: outputFiles[0].text, loader: "text", watchFiles };
    });
  },
};
