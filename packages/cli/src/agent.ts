/** What the agent at the other end of an MCP server has seen so far. The server runs as long as the agent does. */
export class Agent {
  /** The user's design instructions that it has read: "<page id> <version>". */
  readonly instructions = new Set<string>();
  /** The projects ("": none) whose design instructions were looked up for it. */
  readonly instructedFor = new Set<string>();
}
