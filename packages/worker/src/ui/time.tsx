/** Times as the server writes them, in UTC. The script of every page (ui.browser.ts) turns them into the reader's own. */

export function formatTime(iso: string): string {
  return iso.replace("T", " ").slice(0, 16) + " UTC";
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then the date. */
function ago(iso: string): string {
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)} d ago`;
  return iso.slice(0, 10);
}

/** How long ago something was, with the exact time on hover. */
export function Time(props: { iso: string }) {
  return (
    <time datetime={props.iso} title={formatTime(props.iso)}>
      {ago(props.iso)}
    </time>
  );
}
