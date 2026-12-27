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
  if (!d.configured) return "Not set up. Run `rolltop setup --host <host>`.";
  const others = d.other_hosts?.map(originFor) ?? [];
  return [
    `Deployment: ${d.origin}`,
    ...(others.length ? [`Its other address${others.length > 1 ? "es" : ""}: ${others.join(", ")}`] : []),
    `Device: ${d.device_name ?? "?"} (${d.device_id ?? "not logged in"})`,
    `Profile: ${profileDir()}`,
  ].join("\n");
}

export const status = command({
  name: "status",
  help: "  rolltop status                    Show the deployment and device of this profile",
  words: [0, 1],
  run: async ({ words: [url] }) => (url ? pageStatus(url) : deployment()),
  text: (r) => ("configured" in r ? formatDeployment(r) : formatPageStatus(r)),
});

/** The same command, as the help tells of it among those on pages. */
export const statusOfPage = {
  ...status,
  help: "  rolltop status <url>              A page's version, and what its bar says it was made from",
};
