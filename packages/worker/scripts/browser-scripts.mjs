import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { build } from "esbuild";
import { licencesIn } from "../../../scripts/licences.mjs";

/** The texts name the files that they were made of, seen from here unless a build says from where. */
const ROOT = join(import.meta.dirname, "../../..");

/** How a script is made, and how a stylesheet is. */
const HOW = {
  script: { format: "iife", platform: "browser", target: "es2022" },
  style: { target: ["chrome120", "safari17.4", "firefox121"] },
};

/**
 * What runs in the browser is written in files of its own, `<name>.browser.ts`, and so are the styles. The Worker imports
 * such a file as the text that it serves:
 *
 *     import frame from "./frame.browser.ts?script";
 *     import site from "./style/site.css?style";
 *
 * This esbuild plugin makes that text: one file without imports. A script may carry another one along in the same way. The
 * licences of the libraries in it are at its end. A picture, `./icon-192.png?picture`, is its bytes. Whatever bundles the Worker has the plugin: build.mjs beside this folder,
 * and the tests and the comparison in scripts/ at the root.
 *
 * @type {import("esbuild").Plugin}
 */
export const browserScripts = {
  name: "browser scripts",
  setup({ initialOptions: { absWorkingDir = ROOT, alias, nodePaths }, onResolve, onLoad }) {
    onResolve({ filter: /\?(script|style)$/ }, ({ path, resolveDir }) => {
      const [file, made] = path.split("?");
      return { path: join(resolveDir, file), namespace: "browser", pluginData: HOW[made] };
    });
    onResolve({ filter: /\?picture$/ }, ({ path, resolveDir }) => ({
      path: join(resolveDir, path.split("?")[0]),
      namespace: "picture",
    }));
    onLoad({ filter: /./, namespace: "picture" }, async ({ path }) => ({
      contents: await readFile(path),
      loader: "binary",
      watchFiles: [path],
    }));
    onLoad({ filter: /./, namespace: "browser" }, async ({ path, pluginData }) => {
      const { outputFiles, metafile } = await build({
        ...pluginData,
        absWorkingDir,
        entryPoints: [path],
        bundle: true,
        write: false,
        metafile: true,
        charset: "utf8",
        logLevel: "silent", // the bundle that asked for the file tells its errors
        plugins: [browserScripts],
        alias,
        nodePaths,
      });
      const watchFiles = Object.keys(metafile.inputs).map((file) =>
        resolve(absWorkingDir, file.replace(/^browser:/, "")),
      );
      const licences = licencesIn(metafile.outputs, absWorkingDir);
      const contents = outputFiles[0].text + (licences && `/*!\n${licences}*/\n`);
      return { contents, loader: "text", watchFiles };
    });
  },
};
