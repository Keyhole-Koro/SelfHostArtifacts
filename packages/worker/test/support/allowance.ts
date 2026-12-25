/**
 * How often one request may ask D1 and R2, on the free plan: "Subrequests to internal services", as of 2026-12-25 in
 * https://developers.cloudflare.com/workers/platform/limits/. A batch counts once.
 */
const MAX_SUBREQUESTS = 1000;

export class Allowance {
  #left: number;

  constructor(left = MAX_SUBREQUESTS) {
    this.#left = left;
  }

  /** Counts one more, and refuses it when it is one too many. */
  spend(): void {
    if (--this.#left < 0)
      throw new Error(`Too many API requests by single Worker invocation (${MAX_SUBREQUESTS} subrequests).`);
  }
}

/** For what no request does, but a test. */
export const unlimited = new Allowance(Number.POSITIVE_INFINITY);
