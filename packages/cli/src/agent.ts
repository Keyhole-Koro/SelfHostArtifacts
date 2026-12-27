/** What the agent at the other end of an MCP server has seen so far. The server runs as long as the agent does. */
export class Agent {
  /** The user's design instructions that it has read: "<page id> <version>". */
  readonly instructions = new Set<string>();
  /** The projects ("": none) whose design instructions were looked up for it. */
  readonly instructedFor = new Set<string>();
  /** The description of each issue as it knows it, by the issue's key: what it rewrites is told apart from what others changed meanwhile. */
  readonly descriptions = new Map<string, string>();
  /** It was told how the front of a project is judged and changed. */
  knowsFronts = false;
  /** The folder with the pictures of the issues that it read. */
  pictures?: string;
}
