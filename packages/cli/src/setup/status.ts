import { command } from "../operation.ts";
import { formatPageStatus, pageStatus } from "../pages/status.ts";
import { loadConfig, originFor, profileDir } from "../profile.ts";

/** What this computer is set up with. */
function deployment() {
  const config = loadConfig();
  if (!config) return { configured: false as const };
  return { configured: true as const, origin: originFor(config.host), ...config };
}

function formatDeployment(d: ReturnType<typeof deployment>): string {
  if (!d.configured) return "Not set up. Run `artifact setup --host <host>`.";
  return `Deployment: ${d.origin}\nDevice: ${d.device_name ?? "?"} (${d.device_id ?? "not logged in"})\nProfile: ${profileDir()}`;
}

export const status = command({
  name: "status",
  help: "  artifact status                   Show the deployment and device of this profile",
  words: [0, 1],
  run: async ({ words: [url] }) => (url ? pageStatus(url) : deployment()),
  text: (r) => ("configured" in r ? formatDeployment(r) : formatPageStatus(r)),
});

/** The same command, as the help tells of it among those on pages. */
export const statusOfPage = {
  ...status,
  help: "  artifact status <url>             A page's version, and what its bar says it was made from",
};
