/** A file that our pages load. */
export interface Asset {
  name: string;
  /** Its address, which changes with its content: so a browser can keep it for good, and never has an old one. */
  url: string;
  text: string;
}

export const asset = (name: string, text: string): Asset => ({ name, url: `/assets/${name}?${versionOf(text)}`, text });

/** Eight letters that are others as soon as the text is (FNV-1a). */
function versionOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** The answer to a request for an asset. During a deployment the one that answers can be older than the page that asks. */
export function assetResponse({ name, url, text }: Asset, asked: URL): Response {
  const isIt = url === asked.pathname + asked.search;
  return new Response(text, {
    headers: {
      "content-type": `${name.endsWith(".css") ? "text/css" : "text/javascript"}; charset=utf-8`,
      "cache-control": `public, max-age=${isIt ? "31536000, immutable" : "300"}`,
    },
  });
}
