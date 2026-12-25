import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/mcp.ts";

/** An agent with an MCP server of its own, as each session of Claude Code or Codex has one. */
export async function agent() {
  const client = new Client({ name: "test", version: "0" });
  const [here, there] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer().connect(there), client.connect(here)]);
  /** What a tool says to the agent, with ERROR before it when it did not do what it was asked. */
  const call = async (tool: string, args: Record<string, unknown> = {}): Promise<string> => {
    const { isError, content } = await client.callTool({ name: tool, arguments: args });
    const said = (content as { text: string }[]).map(({ text }) => text).join("\n");
    return isError ? `ERROR ${said}` : said;
  };
  return { client, call };
}
