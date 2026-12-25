/**
 * How a document in a frame and the screen of ours around it talk. messages.ts has what they say.
 *
 * Whatever is open in the frame may send messages to the screen, and hears those that the screen sends to the frame.
 * That is enough to follow a link. But some of what a frame says is saved in the reader's name, and then it has to come
 * from the very document that the screen has opened: a link in a page, or the browser's Back button, can put a page of
 * somebody else into the frame. So a page that is filled in and the editors have a line of their own to the screen. The
 * document opens it: before any link in it can be clicked, it sends one end of a channel and the token of its own
 * address, which nobody else's page knows. Only the first line counts.
 */
import { type Arrived, arrived, type FromEditor, type FromFrame, type ToEditor, type ToFrame } from "../messages.ts";

/** In the frame: says something to the screen around it. In a tab of its own a document has none, and talks to nobody. */
export function tell(message: FromFrame, ports: MessagePort[] = []): void {
  if (window.parent !== window) window.parent.postMessage(message, "*", ports);
}

/** In the frame: hears the messages of this type from the screen around it. */
export function hear(type: ToFrame["type"], heard: (message: Arrived) => void): void {
  window.addEventListener("message", (e) => {
    const message = arrived(e.data);
    if (e.source === window.parent && message?.type === type) heard(message);
  });
}

/** The token in the path of a page in a frame: /c/<token>/… */
export const tokenIn = (path: string): string => path.split("/")[2] ?? "";

/** The end of the line that the document in the frame has. */
export interface Line {
  tell(message: FromEditor): void;
  /** What the screen has said until now has waited. */
  hear(heard: (message: Arrived) => void): void;
}

/** In the frame: opens the line. */
export function openLine(): Line {
  const { port1: here, port2: there } = new MessageChannel();
  tell({ type: "artifact:line", token: tokenIn(location.pathname) }, [there]);
  return {
    tell: (message) => here.postMessage(message),
    hear: (heard) => hearAt(here, heard),
  };
}

/**
 * In the screen: takes the line of the document at `token` in `frame`, unless that is `over`. Gives what to answer with,
 * which waits until the line is there. `reopened` is called when the same address is opened in the frame once more: that
 * has no line.
 */
export function takeLine(
  frame: HTMLIFrameElement,
  token: string,
  heard: (message: Arrived) => void,
  reopened = () => {},
  over?: AbortSignal,
): (message: ToEditor) => void {
  const waiting: ToEditor[] = [];
  let line: MessagePort | undefined;
  const open = (e: MessageEvent) => {
    const message = arrived(e.data);
    const [port] = e.ports;
    if (e.source !== frame.contentWindow || message?.type !== "artifact:line" || message["token"] !== token) return;
    if (!port) return;
    if (line) return reopened();
    line = port;
    hearAt(line, heard);
    for (const early of waiting) line.postMessage(early);
  };
  window.addEventListener("message", open, over && { signal: over });
  return (message) => {
    if (line) line.postMessage(message);
    else waiting.push(message);
  };
}

function hearAt(port: MessagePort, heard: (message: Arrived) => void): void {
  port.onmessage = (e) => {
    const message = arrived(e.data);
    if (message) heard(message);
  };
}
