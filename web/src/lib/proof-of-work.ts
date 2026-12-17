/** How many zero bits the SHA-256 digest starts with. */
export function leadingZeroBits(digest: Uint8Array): number {
  let zeros = 0;
  for (const byte of digest) {
    if (byte !== 0) return zeros + Math.clz32(byte) - 24;
    zeros += 8;
  }
  return zeros;
}

/**
 * Finds a nonce such that SHA-256 of the challenge followed by it starts with `bits` zero bits,
 * the puzzle the waiting room asks for. Hashes go in batches, since WebCrypto answers each one later.
 */
export async function solve(challenge: string, bits: number, batch = 256): Promise<string> {
  const encoder = new TextEncoder();
  for (let start = 0; ; start += batch) {
    const nonces = Array.from({ length: batch }, (_, i) => String(start + i));
    const digests = await Promise.all(
      nonces.map((nonce) => crypto.subtle.digest("SHA-256", encoder.encode(challenge + nonce))),
    );
    const found = digests.findIndex((digest) => leadingZeroBits(new Uint8Array(digest)) >= bits);
    if (found >= 0) return nonces[found];
  }
}
