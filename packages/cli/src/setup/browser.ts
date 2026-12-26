import { spawn, spawnSync } from "node:child_process";
import { flag, type Given, value } from "../options.ts";
import { onPath } from "../program.ts";
import { setting } from "../setting.ts";

/** What every command that opens a page takes. */
export const BROWSER_OPTIONS = { browser: value, "no-browser": flag };

/**
 * Short names for `--browser` / ARTIFACT_BROWSER. On Linux each lists candidates in order:
 * a command on PATH, or a Flatpak app (Fedora and others ship browsers as Flatpaks).
 */
const BROWSERS: Record<string, { linux?: string[][]; darwin?: string[]; win32?: string[] }> = {
  chrome: {
    linux: [
      ["google-chrome"],
      ["google-chrome-stable"],
      ["chromium"],
      ["chromium-browser"],
      ["flatpak", "run", "com.google.Chrome"],
      ["flatpak", "run", "org.chromium.Chromium"],
    ],
    darwin: ["open", "-a", "Google Chrome"],
    win32: ["cmd", "/c", "start", "", "chrome"],
  },
  firefox: {
    linux: [["firefox"], ["flatpak", "run", "org.mozilla.firefox"]],
    darwin: ["open", "-a", "Firefox"],
    win32: ["cmd", "/c", "start", "", "firefox"],
  },
  edge: {
    linux: [["microsoft-edge"], ["microsoft-edge-stable"], ["flatpak", "run", "com.microsoft.Edge"]],
    darwin: ["open", "-a", "Microsoft Edge"],
    win32: ["cmd", "/c", "start", "", "msedge"],
  },
  safari: { darwin: ["open", "-a", "Safari"] },
};

function available(candidate: string[]): boolean {
  const [command, , app] = candidate;
  if (command === "flatpak") return spawnSync("flatpak", ["info", app!], { stdio: "ignore" }).status === 0;
  return onPath(command!);
}

/** The command line that opens a URL: the chosen browser, or the system default. */
function browserCommand(choice: string | undefined): string[] {
  const { platform } = process;
  if (choice) {
    const named = BROWSERS[choice.toLowerCase()];
    if (platform === "linux" && named?.linux) return named.linux.find(available) ?? named.linux[0]!;
    if (platform === "darwin" && named?.darwin) return named.darwin;
    if (platform === "win32" && named?.win32) return named.win32;
    return choice.split(/\s+/); // a command such as "google-chrome" or "flatpak run com.brave.Browser"
  }
  if (platform === "darwin") return ["open"];
  if (platform === "win32") return ["cmd", "/c", "start", ""];
  return ["xdg-open"];
}

/**
 * Opens a page in the browser of --browser, else ARTIFACT_BROWSER, else BROWSER, else the system
 * default. Each may be a short name (chrome, firefox, edge, safari), a command, or "none". Whoever
 * calls this prints the URL too.
 */
export function openBrowser(url: string, options: Given<typeof BROWSER_OPTIONS>): void {
  if (options["no-browser"]) return;
  const choice = options.browser || setting("BROWSER") || process.env["BROWSER"] || undefined;
  if (choice && /^(none|false|0|off)$/i.test(choice)) return;
  const [command, ...args] = browserCommand(choice);
  try {
    spawn(command!, [...args, url], { stdio: "ignore", detached: true })
      .on("error", () => {})
      .unref();
  } catch {
    // The person has the URL to open by hand.
  }
}
