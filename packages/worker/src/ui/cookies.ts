// What a browser remembers for the server, so that a page comes as its reader wants it. Our script sets them; they say
// nothing about who somebody is.

/** How many minutes the reader's clocks are ahead of UTC. */
export const AHEAD_COOKIE = "ahead";
/**
 * Which panes they folded in a project, or where there is none (""): "left:1,right:0". And "stays:1": in a window that
 * shows the left pane only when it is asked for, they have asked for it, and it stays until they send it away.
 */
export const foldedCookie = (project: string): string => `folded.${encodeURIComponent(project)}`;
/** How they saw the issues of a project the last time that they chose, or those of all projects (""): "board" or "list". */
export const issuesCookie = (project: string): string => `issues.${encodeURIComponent(project)}`;
