/** Where the pictures are that a text shows, and the files that it names: beside it on the site, or still in this browser. */
import { reach } from "../../../ui/reach.browser.ts";
import { urlToOpen } from "./links.ts";
import { isPutIn } from "./picture-paths.ts";
import type { Pictures } from "./pictures.browser.ts";

export class Files {
  readonly #page: string;
  readonly #version: string;
  readonly #pictures: Pictures;
  /** The folder of the text: /c/<token>/docs/. Whoever has the token gets the files, for ten minutes. */
  #folder: string;
  #renewing: Promise<void> | undefined;

  constructor({ page, version, files }: DOMStringMap, pictures: Pictures) {
    [this.#page, this.#version, this.#folder] = [page!, version!, files!];
    this.#pictures = pictures;
  }

  /** The address of a picture that the text names. Undefined for one that is not the page's own. */
  async pictureAt(src: string): Promise<string | undefined> {
    if (/^data:image\//i.test(src)) return src;
    return isPutIn(src) ? ((await this.#pictures.at(src))?.url ?? this.#at(src)) : this.#at(src);
  }

  /** Where a link in the text leads: to a place in the page, a file of it, another page or another site. */
  linkTo(href: string): string | undefined {
    return href.startsWith("#") ? `/a/${this.#page}${href}` : urlToOpen(this.#at(href) ?? href);
  }

  #at(address: string): string | undefined {
    // One that begins with its scheme or with a "/" is no file beside the text, and neither is a place in it.
    if (/^(?:[a-z][a-z\d+.-]*:|\/|#|$)/i.test(address)) return undefined;
    const { pathname, href } = new URL(address, location.origin + this.#folder);
    return pathname.startsWith(this.#root) ? href : undefined;
  }
  get #root(): string {
    return this.#folder.split("/", 3).join("/");
  }

  /** Asks for another token, if the one in this address is still the last one. */
  async renew(url: string): Promise<void> {
    if (!url.includes(this.#root)) return;
    this.#renewing ??= this.#ask().finally(() => {
      this.#renewing = undefined;
    });
    await this.#renewing;
  }
  async #ask(): Promise<void> {
    const answer = await reach(`/a/${this.#page}/token?v=${this.#version}`);
    if (!answer?.ok || !answer.text.startsWith("{")) return;
    const { src } = JSON.parse(answer.text) as { src: string };
    this.#folder = src.split("/", 3).join("/") + this.#folder.slice(this.#root.length);
  }
}
