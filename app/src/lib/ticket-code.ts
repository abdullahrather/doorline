import * as ed from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';

ed.hashes.sha512 = sha512;

/**
 * What a ticket's QR code says. A code is base64url (no padding) of a payload signed with the
 * event's Ed25519 key, then the 64-byte signature. The payload is a format byte, the ticket's,
 * event's and ticket type's IDs (16 bytes each) and the ticket's version (4 bytes, big-endian).
 * Format 1 ends there; format 2, for a seat, goes on with its section, row and number, each a
 * length byte and that many bytes of UTF-8.
 */
export type TicketCode = { id: string; eventId: string; ticketTypeId: string; version: number; seat?: CodeSeat };

/** A seat as printed on the ticket. */
export type CodeSeat = { section: string; row: string; number: string };

const PAYLOAD = 53;
const SIGNATURE = 64;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The bytes of base64url text without padding, or null when it isn't that. */
export function fromBase64Url(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of text) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) return null;
    value = (value << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[at++] = (value >> bits) & 0xff;
    }
  }
  return out;
}

function uuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Reads a code signed with the key whose public half is publicKey (base64url), or null if it isn't one. */
export function readCode(code: string, publicKey: string): TicketCode | null {
  const raw = fromBase64Url(code.trim());
  const key = fromBase64Url(publicKey);
  if (!raw || !key || key.length !== 32 || raw.length < PAYLOAD + SIGNATURE) return null;
  let end = PAYLOAD;
  const parts: string[] = [];
  if (raw[0] === 2) {
    for (let i = 0; i < 3; i++) {
      if (end >= raw.length) return null;
      const length = raw[end];
      if (end + 1 + length > raw.length) return null;
      const part = utf8(raw.subarray(end + 1, end + 1 + length));
      if (part === null) return null;
      parts.push(part);
      end += 1 + length;
    }
  } else if (raw[0] !== 1) {
    return null;
  }
  if (raw.length !== end + SIGNATURE) return null;
  let valid = false;
  try {
    valid = ed.verify(raw.subarray(end), raw.subarray(0, end), key);
  } catch {
    return null;
  }
  if (!valid) return null;
  const version = new DataView(raw.buffer, raw.byteOffset + 49, 4).getUint32(0);
  const read: TicketCode = { id: uuid(raw.subarray(1, 17)), eventId: uuid(raw.subarray(17, 33)), ticketTypeId: uuid(raw.subarray(33, 49)), version };
  if (parts.length === 3) read.seat = { section: parts[0], row: parts[1], number: parts[2] };
  return read;
}

/** UTF-8 bytes as text, or null when they aren't UTF-8. Works on any JavaScript engine the app runs on. */
function utf8(bytes: Uint8Array): string | null {
  try {
    return decodeURIComponent(Array.from(bytes, (b) => `%${b.toString(16).padStart(2, '0')}`).join(''));
  } catch {
    return null;
  }
}
