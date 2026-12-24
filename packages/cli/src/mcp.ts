import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Agent } from "./agent.ts";
import { ArtifactError } from "./client.ts";
import { ISSUE_INSTRUCTIONS, registerIssueTools } from "./issue-tools.ts";
import type { Tool } from "./operation.ts";
import { PAGE_TOOLS } from "./pages/commands.ts";
import { SECRET_TOOLS } from "./secrets/commands.ts";
import { VAULT_TOOLS } from "./vault/commands.ts";
import { VERSION } from "./version.ts";

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

function text(t: string): ToolResult {
  return { content: [{ type: "text", text: t }] };
}

/** Every failure becomes an MCP tool error whose text tells the agent what to do next. */
async function run(fn: () => Promise<string>): Promise<ToolResult> {
  try {
    return text(await fn());
  } catch (e) {
    const message = e instanceof ArtifactError ? e.message : `Unexpected error: ${(e as Error).message}`;
    return { ...text(message), isError: true };
  }
}

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "artifact", version: VERSION },
    {
      instructions:
        "Publishes HTML pages to the user's own private site. Before you write or restyle a page, call design: it returns how the user " +
        "wants their pages to look and read, for every page and for this project. Then read the selfhost-artifact-design skill for the rest.\n" +
        ISSUE_INSTRUCTIONS,
    },
  );

  const agent = new Agent();
  const add = (tools: readonly Tool[]) => {
    for (const { name, title, description, annotations, input, run: use } of tools)
      server.registerTool(name, { title, description, inputSchema: input(z), annotations }, (given) =>
        run(() => use(given, agent)),
      );
  };
  add(PAGE_TOOLS);

  add(VAULT_TOOLS);
  add(SECRET_TOOLS);
  registerIssueTools(server, run);
  return server;
}

export async function serveMcp(): Promise<void> {
  await createServer().connect(new StdioServerTransport());
}
