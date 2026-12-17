import * as Crypto from 'expo-crypto';

import { api, type CheckIn, type DoorList, type DoorTicket, type Scan, type ScanSyncResult } from './api/client';
import { doorFile, loadSaved, save, saveDoorList } from './saved';
import { readCode } from './ticket-code';

/** An event's door list on this phone, with the check-ins it knows of and the scans still to send. */
export type Door = {
  organisationId: string;
  list: DoorList;
  /** By ticket ID. */
  checkIns: Record<string, CheckIn>;
  /** Scans that let someone in and haven't reached the server yet. */
  pending: Scan[];
  cursor: number;
  /** When the list or a sync last came from the server. */
  syncedAt: string;
};

/** What scanning a code means for the person at the door. */
export type Verdict =
  | { kind: 'in'; ticket: DoorTicket | undefined; typeName: string | undefined }
  | { kind: 'used'; ticket: DoorTicket | undefined; typeName: string | undefined; checkIn: CheckIn }
  | { kind: 'wrong_entrance'; ticket: DoorTicket | undefined; typeName: string | undefined }
  | { kind: 'invalid'; reason: 'not_a_ticket' | 'other_event' | 'cancelled' | 'replaced' };

/**
 * Checks a scanned code against the door list, with no connection. A code signed with the event's
 * key for a ticket the list doesn't have yet was bought after the list came, so it lets them in.
 */
export function check(door: Door, code: string, entranceId: string | undefined): Verdict {
  const read = readCode(code, door.list.ticket_key.public_key);
  if (!read) return { kind: 'invalid', reason: 'not_a_ticket' };
  if (read.eventId !== door.list.event.id) return { kind: 'invalid', reason: 'other_event' };
  const ticket = door.list.tickets.find((t) => t.id === read.id);
  if (ticket?.status === 'cancelled') return { kind: 'invalid', reason: 'cancelled' };
  if (ticket && read.version < ticket.version) return { kind: 'invalid', reason: 'replaced' };
  const typeName = door.list.ticket_types.find((t) => t.id === read.ticketTypeId)?.name;
  const entrance = door.list.entrances.find((e) => e.id === entranceId);
  if (entrance && entrance.ticket_type_ids.length > 0 && !entrance.ticket_type_ids.includes(read.ticketTypeId)) {
    return { kind: 'wrong_entrance', ticket, typeName };
  }
  const checkIn = door.checkIns[read.id];
  if (checkIn) return { kind: 'used', ticket, typeName, checkIn };
  return { kind: 'in', ticket, typeName };
}

/** Lets the ticket in a code in: a check-in here at once, and a scan to send. */
export function admit(door: Door, code: string, entranceId: string | undefined, deviceId: string, now = new Date()): Door {
  const read = readCode(code, door.list.ticket_key.public_key)!;
  const scan: Scan = { id: Crypto.randomUUID(), ticket_id: read.id, version: read.version, scanned_at: now.toISOString(), entrance_id: entranceId };
  const checkIn: CheckIn = { ticket_id: read.id, scan_id: scan.id, entrance_id: entranceId, device_id: deviceId, scanned_at: scan.scanned_at };
  return { ...door, checkIns: { ...door.checkIns, [read.id]: checkIn }, pending: [...door.pending, scan] };
}

export async function loadDoor(eventId: string): Promise<Door | null> {
  try {
    const f = doorFile(eventId);
    return f.exists ? (JSON.parse(await f.text()) as Door) : null;
  } catch {
    return null;
  }
}

/** Keeps the door on the phone, unless signing out came since asOf. */
export function saveDoor(door: Door, asOf?: number): Promise<void> {
  return saveDoorList(door.list.event.id, JSON.stringify(door), asOf);
}

/** This phone's name in check-ins, made once and kept. */
export async function deviceId(): Promise<string> {
  const { deviceId: saved } = await loadSaved();
  if (saved) return saved;
  const id = Crypto.randomUUID();
  await save({ deviceId: id });
  return id;
}

export type Problem = { problem: 'offline' | 'signed_out' | 'gone' };

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

function problem(status: number): Problem {
  return { problem: status === 401 ? 'signed_out' : status === 404 ? 'gone' : 'offline' };
}

export async function download(token: string, organisationId: string, eventId: string): Promise<{ list: DoorList } | Problem> {
  try {
    const { data, response } = await api.GET('/organisations/{organisationId}/events/{eventId}/door', {
      headers: bearer(token),
      params: { path: { organisationId, eventId } },
    });
    return data ? { list: data } : problem(response.status);
  } catch {
    return { problem: 'offline' };
  }
}

/** A fresh door list in place of the kept one; scans not yet sent, and their check-ins, stay. */
export function applyDownload(organisationId: string, list: DoorList, kept: Door | null): Door {
  const checkIns = Object.fromEntries(list.check_ins.map((c) => [c.ticket_id, c]));
  for (const scan of kept?.pending ?? []) checkIns[scan.ticket_id] ??= kept!.checkIns[scan.ticket_id];
  return { organisationId, list, checkIns, pending: kept?.pending ?? [], cursor: list.cursor, syncedAt: new Date().toISOString() };
}

export type Synced = { sent: Scan[]; result: ScanSyncResult };

/** Sends the scans waiting and asks for the check-ins other devices made. */
export async function sync(token: string, door: Door, device: string): Promise<Synced | Problem> {
  const sent = door.pending;
  try {
    const { data, response } = await api.POST('/organisations/{organisationId}/events/{eventId}/door/scans', {
      headers: bearer(token),
      params: { path: { organisationId: door.organisationId, eventId: door.list.event.id } },
      body: { device_id: device, cursor: door.cursor, scans: sent },
    });
    return data ? { sent, result: data } : problem(response.status);
  } catch {
    return { problem: 'offline' };
  }
}

/**
 * Takes a sync's answer into the door as it is now, with scans made while it ran. When another
 * device scanned a ticket earlier, its check-in replaces the one made here; a scan the server
 * refused takes its check-in away.
 */
export function applySync(door: Door, { sent, result }: Synced): Door {
  const checkIns = { ...door.checkIns };
  for (const c of result.check_ins) checkIns[c.ticket_id] = c;
  for (const r of result.results) {
    if (r.check_in) checkIns[r.check_in.ticket_id] = r.check_in;
    const scan = sent.find((s) => s.id === r.scan_id);
    if (!r.check_in && scan && checkIns[scan.ticket_id]?.scan_id === scan.id) delete checkIns[scan.ticket_id];
  }
  const ids = new Set(sent.map((s) => s.id));
  return { ...door, checkIns, pending: door.pending.filter((s) => !ids.has(s.id)), cursor: Math.max(door.cursor, result.cursor), syncedAt: new Date().toISOString() };
}
