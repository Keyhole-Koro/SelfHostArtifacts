// URL is a global wherever this package runs (Node, Workers, browsers); only what this package uses.
declare class URL {
  constructor(url: string, base?: string | URL);
  readonly origin: string;
  readonly protocol: string;
  readonly host: string;
  readonly hostname: string;
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly username: string;
  readonly password: string;
}

// So are these; only what secret-crypto.ts uses.
type BufferSource = ArrayBuffer | Uint8Array<ArrayBuffer>;
interface CryptoKey {
  readonly extractable: boolean;
}
declare const crypto: {
  readonly subtle: {
    generateKey(how: object, extractable: boolean, uses: string[]): Promise<unknown>;
    exportKey(format: "raw", key: CryptoKey): Promise<unknown>;
    importKey(raw: "raw", key: BufferSource, how: unknown, extractable: boolean, uses: string[]): Promise<CryptoKey>;
    deriveBits(how: object, key: CryptoKey, length: number): Promise<ArrayBuffer>;
    deriveKey(how: object, key: CryptoKey, what: object, extractable: boolean, uses: string[]): Promise<CryptoKey>;
    decrypt(how: object, key: CryptoKey, data: BufferSource): Promise<ArrayBuffer>;
    digest(how: string, data: BufferSource): Promise<ArrayBuffer>;
  };
};
declare class TextEncoder {
  encode(text: string): Uint8Array;
}
declare class TextDecoder {
  decode(data: BufferSource): string;
}
declare function atob(base64: string): string;
declare function btoa(binary: string): string;
