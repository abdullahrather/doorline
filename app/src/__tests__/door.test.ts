import type { DoorList } from '../lib/api/client';
import { admit, applyDownload, applySync, check, checkTicket, counts, findTickets, type Door, type Entry } from '../lib/door';
import { publicKey, sign } from '../test/codes';

let mockUuids = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuids).padStart(12, '0')}` }));
jest.mock('expo-file-system', () => jest.requireActual('../test/fake-file-system'));

const eventId = '01a283f6-33d5-77ce-9470-ad7c60ec72ab';
const standing = '01a283f6-0000-7000-8000-000000000001';
const vip = '01a283f6-0000-7000-8000-000000000002';
const lounge = '01a283f6-0000-7000-8000-0000000000e1';
const ticket = (n: number, type = standing, version = 1, status: 'valid' | 'cancelled' = 'valid') => ({
  id: `01a28605-0000-7000-8000-${String(n).padStart(12, '0')}`,
  ticket_type_id: type,
  version,
  status,
  holder: `Guest ${n}`,
});
const tickets = [ticket(1), ticket(2, standing, 2), ticket(3, standing, 1, 'cancelled'), ticket(4, vip)];
const list: DoorList = {
  event: {
    id: eventId,
    slug: 'harbour-lights',
    status: 'published',
    venue_id: '01a2',
    name: 'Harbour Lights',
    description: '',
    starts_at: '2027-07-01T17:00:00Z',
    ends_at: '2027-07-01T23:00:00Z',
    time_zone: 'Europe/Berlin',
    currency: 'EUR',
    tax_rate_ppm: 0,
  },
  ticket_key: { algorithm: 'Ed25519', public_key: publicKey },
  ticket_types: [
    { id: standing, name: 'Standing' },
    { id: vip, name: 'VIP' },
  ],
  entrances: [{ id: lounge, name: 'VIP lounge', ticket_type_ids: [vip] }],
  tickets,
  check_ins: [],
  cursor: 0,
};
const door = (entranceId?: string): Door => ({ ...applyDownload('org', list, null), entranceId });
const entry = (t: { id: string; ticket_type_id: string }, version = 1): Entry => ({ id: t.id, ticketTypeId: t.ticket_type_id, version });
const codeFor = (t: { id: string; ticket_type_id: string }, version = 1, event = eventId) =>
  sign({ id: t.id, eventId: event, ticketTypeId: t.ticket_type_id, version });

beforeEach(() => {
  mockUuids = 0;
});

describe('check', () => {
  it('gives the seat: from the guest list, with its kind, or from the code of a ticket the list lacks', () => {
    const seat = { section: 'Stalls', row: 'C', number: '1', kind: 'wheelchair' as const };
    const seated = { ...ticket(5), seat };
    const withSeats: Door = { ...door(), list: { ...list, tickets: [...tickets, seated] } };
    const signed = (t: { id: string }) => sign({ id: t.id, eventId, ticketTypeId: standing, version: 1, seat: { section: 'Stalls', row: 'C', number: '1' } });
    expect(check(withSeats, signed(seated))).toMatchObject({ kind: 'in', seat });
    expect(checkTicket(withSeats, seated)).toMatchObject({ kind: 'in', seat });
    expect(check(withSeats, signed(ticket(9)))).toMatchObject({ kind: 'in', ticket: undefined, seat: { section: 'Stalls', row: 'C', number: '1' } });
    const inside = admit(withSeats, entry(seated), 'phone-a');
    expect(check(inside, signed(seated))).toMatchObject({ kind: 'used', seat });
    expect(check(door(), codeFor(tickets[0]))).not.toHaveProperty('seat', expect.anything());
  });

  it('lets a valid ticket in once, then says it is used', () => {
    const code = codeFor(tickets[0]);
    expect(check(door(), code)).toEqual({ kind: 'in', ticket: tickets[0], typeName: 'Standing', entry: entry(tickets[0]) });
    const after = admit(door(), entry(tickets[0]), 'phone-a', new Date('2027-07-01T18:00:00Z'));
    expect(after.pending).toEqual([
      { id: '00000000-0000-4000-8000-000000000001', ticket_id: tickets[0].id, version: 1, scanned_at: '2027-07-01T18:00:00.000Z', entrance_id: undefined },
    ]);
    expect(check(after, code)).toMatchObject({ kind: 'used', checkIn: { device_id: 'phone-a', scanned_at: '2027-07-01T18:00:00.000Z' } });
  });

  it('refuses codes that are forged, for another event, cancelled or from before the ticket was sent on', () => {
    expect(check(door(), sign({ id: tickets[0].id, eventId, ticketTypeId: standing, version: 1 }, true))).toEqual({ kind: 'invalid', reason: 'not_a_ticket' });
    expect(check(door(), 'https://example.com')).toEqual({ kind: 'invalid', reason: 'not_a_ticket' });
    expect(check(door(), codeFor(tickets[0], 1, '01a283f6-ffff-7000-8000-000000000000'))).toEqual({ kind: 'invalid', reason: 'other_event' });
    expect(check(door(), codeFor(tickets[2]))).toEqual({ kind: 'invalid', reason: 'cancelled' });
    expect(check(door(), codeFor(tickets[1], 1))).toEqual({ kind: 'invalid', reason: 'replaced' });
    expect(check(door(), codeFor(tickets[1], 2))).toMatchObject({ kind: 'in' });
  });

  it('lets in a genuine ticket bought or sent on after the list came', () => {
    expect(check(door(), codeFor(ticket(9)))).toMatchObject({ kind: 'in', ticket: undefined, typeName: 'Standing' });
    expect(check(door(), codeFor(tickets[0], 2))).toMatchObject({ kind: 'in', ticket: tickets[0], entry: { version: 2 } });
  });

  it('keeps tickets to the entrance chosen on the phone, and records it with the scan', () => {
    expect(check(door(lounge), codeFor(tickets[0]))).toMatchObject({ kind: 'wrong_entrance', ticket: tickets[0] });
    expect(check(door(lounge), codeFor(tickets[3]))).toMatchObject({ kind: 'in', typeName: 'VIP' });
    const after = admit(door(lounge), entry(tickets[3]), 'phone-a');
    expect(after.pending[0].entrance_id).toBe(lounge);
    expect(after.checkIns[tickets[3].id].entrance_id).toBe(lounge);
  });
});

describe('checkTicket', () => {
  it('checks a ticket found by name as if its current code were scanned', () => {
    expect(checkTicket(door(), tickets[1])).toMatchObject({ kind: 'in', entry: { version: 2 } });
    expect(checkTicket(door(), tickets[2])).toEqual({ kind: 'invalid', reason: 'cancelled' });
    expect(checkTicket(door(lounge), tickets[0])).toMatchObject({ kind: 'wrong_entrance' });
    expect(checkTicket(admit(door(), entry(tickets[0]), 'phone-a'), tickets[0])).toMatchObject({ kind: 'used' });
  });
});

describe('findTickets', () => {
  const named = { ...door(), list: { ...list, tickets: [ticket(1), { ...ticket(2), holder: 'Jörg Müller' }, { ...ticket(3), holder: 'Ada Lindqvist' }] } };

  it('finds holders by every word typed, ignoring case and accents', () => {
    expect(findTickets(named, 'jorg').map((t) => t.holder)).toEqual(['Jörg Müller']);
    expect(findTickets(named, 'MÜLLER j').map((t) => t.holder)).toEqual(['Jörg Müller']);
    expect(findTickets(named, 'lind ada').map((t) => t.holder)).toEqual(['Ada Lindqvist']);
    expect(findTickets(named, 'guest').map((t) => t.holder)).toEqual(['Guest 1']);
    expect(findTickets(named, '  ')).toEqual([]);
  });
});

describe('counts', () => {
  it('counts who is in against the valid tickets', () => {
    expect(counts(door())).toEqual({ inside: 0, tickets: 3 });
    expect(counts(admit(door(), entry(tickets[0]), 'phone-a'))).toEqual({ inside: 1, tickets: 3 });
  });

  it('counts a ticket bought after the list came, and not one cancelled after it came in', () => {
    const newer = ticket(5);
    const d = admit(admit(door(), entry(newer), 'phone-a'), entry(tickets[0]), 'phone-a');
    expect(counts(d)).toEqual({ inside: 2, tickets: 4 });
    const cancelled = { ...d, list: { ...d.list, tickets: d.list.tickets.map((t) => (t.id === tickets[0].id ? { ...t, status: 'cancelled' as const } : t)) } };
    expect(counts(cancelled)).toEqual({ inside: 1, tickets: 3 });
  });
});

describe('applySync', () => {
  it('takes in earlier check-ins from other devices, drops refused scans and keeps scans made meanwhile', () => {
    let d = admit(door(), entry(tickets[0]), 'phone-a', new Date('2027-07-01T18:00:00Z'));
    d = admit(d, entry(tickets[1], 2), 'phone-a', new Date('2027-07-01T18:01:00Z'));
    const sent = d.pending;
    // While the sync runs, another ticket is scanned here.
    const meanwhile = admit(d, entry(tickets[3]), 'phone-a', new Date('2027-07-01T18:02:00Z'));
    const earlier = { ticket_id: tickets[0].id, scan_id: 'b-1', device_id: 'phone-b', scanned_at: '2027-07-01T17:59:00Z' };
    const synced = applySync(meanwhile, {
      sent,
      result: {
        results: [
          { scan_id: sent[0].id, result: 'already_used', check_in: earlier },
          { scan_id: sent[1].id, result: 'invalid' },
        ],
        check_ins: [earlier],
        cursor: 7,
      },
    });
    expect(synced.checkIns[tickets[0].id]).toEqual(earlier);
    expect(synced.checkIns[tickets[1].id]).toBeUndefined();
    expect(synced.checkIns[tickets[3].id]).toMatchObject({ device_id: 'phone-a' });
    expect(synced.pending.map((s) => s.ticket_id)).toEqual([tickets[3].id]);
    expect(synced.cursor).toBe(7);
  });
});

describe('applyDownload', () => {
  it('keeps the check-ins of scans not sent yet, and the entrance chosen while it still exists', () => {
    const d = admit(door(lounge), entry(tickets[3]), 'phone-a');
    const fresh = applyDownload('org', { ...list, cursor: 3, check_ins: [] }, d);
    expect(fresh.pending).toHaveLength(1);
    expect(fresh.checkIns[tickets[3].id]).toBeDefined();
    expect(fresh.cursor).toBe(3);
    expect(fresh.entranceId).toBe(lounge);
    expect(applyDownload('org', { ...list, entrances: [] }, d).entranceId).toBeUndefined();
  });
});
