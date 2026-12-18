// Signs ticket codes as the server does, with a test key, for tests.
import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';

ed.hashes.sha512 = sha512;

const seed = new Uint8Array(32).fill(7);
const otherSeed = new Uint8Array(32).fill(9);

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function uuidBytes(id: string): Uint8Array {
  return Uint8Array.from(Buffer.from(id.replace(/-/g, ''), 'hex'));
}

export const publicKey = base64Url(ed.getPublicKey(seed));

export type Signed = { id: string; eventId: string; ticketTypeId: string; version: number; seat?: { section: string; row: string; number: string } };

/** The code for a ticket, format 2 when it has a seat; with forged, signed with a key that isn't the event's. */
export function sign(t: Signed, forged = false): string {
  const head = new Uint8Array(53);
  head[0] = t.seat ? 2 : 1;
  head.set(uuidBytes(t.id), 1);
  head.set(uuidBytes(t.eventId), 17);
  head.set(uuidBytes(t.ticketTypeId), 33);
  new DataView(head.buffer).setUint32(49, t.version);
  const parts = t.seat ? [t.seat.section, t.seat.row, t.seat.number].map((part) => Buffer.from(part, 'utf8')) : [];
  const payload = Buffer.concat([head, ...parts.flatMap((part) => [Uint8Array.of(part.length), part])]);
  const signature = ed.sign(payload, forged ? otherSeed : seed);
  return base64Url(Buffer.concat([payload, signature]));
}
