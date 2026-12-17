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

export type Signed = { id: string; eventId: string; ticketTypeId: string; version: number };

/** The code for a ticket; with forged, signed with a key that isn't the event's. */
export function sign(t: Signed, forged = false): string {
  const payload = new Uint8Array(53);
  payload[0] = 1;
  payload.set(uuidBytes(t.id), 1);
  payload.set(uuidBytes(t.eventId), 17);
  payload.set(uuidBytes(t.ticketTypeId), 33);
  new DataView(payload.buffer).setUint32(49, t.version);
  const signature = ed.sign(payload, forged ? otherSeed : seed);
  const code = new Uint8Array(117);
  code.set(payload);
  code.set(signature, 53);
  return base64Url(code);
}
