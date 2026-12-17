import type { DoorList } from '../lib/api/client';
import { admit, applyDownload, applySync, check, type Door } from '../lib/door';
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
const door = (): Door => applyDownload('org', list, null);
const codeFor = (t: { id: string; ticket_type_id: string }, version = 1, event = eventId) =>
  sign({ id: t.id, eventId: event, ticketTypeId: t.ticket_type_id, version });

beforeEach(() => {
  mockUuids = 0;
});

describe('check', () => {
  it('lets a valid ticket in once, then says it is used', () => {
    const code = codeFor(tickets[0]);
    expect(check(door(), code, undefined)).toMatchObject({ kind: 'in', ticket: tickets[0], typeName: 'Standing' });
    const after = admit(door(), code, undefined, 'phone-a', new Date('2027-07-01T18:00:00Z'));
    expect(after.pending).toEqual([
      { id: '00000000-0000-4000-8000-000000000001', ticket_id: tickets[0].id, version: 1, scanned_at: '2027-07-01T18:00:00.000Z', entrance_id: undefined },
    ]);
    expect(check(after, code, undefined)).toMatchObject({ kind: 'used', checkIn: { device_id: 'phone-a', scanned_at: '2027-07-01T18:00:00.000Z' } });
  });

  it('refuses codes that are forged, for another event, cancelled or from before the ticket was sent on', () => {
    expect(check(door(), sign({ id: tickets[0].id, eventId, ticketTypeId: standing, version: 1 }, true), undefined)).toEqual({
      kind: 'invalid',
      reason: 'not_a_ticket',
    });
    expect(check(door(), 'https://example.com', undefined)).toEqual({ kind: 'invalid', reason: 'not_a_ticket' });
    expect(check(door(), codeFor(tickets[0], 1, '01a283f6-ffff-7000-8000-000000000000'), undefined)).toEqual({ kind: 'invalid', reason: 'other_event' });
    expect(check(door(), codeFor(tickets[2]), undefined)).toEqual({ kind: 'invalid', reason: 'cancelled' });
    expect(check(door(), codeFor(tickets[1], 1), undefined)).toEqual({ kind: 'invalid', reason: 'replaced' });
    expect(check(door(), codeFor(tickets[1], 2), undefined)).toMatchObject({ kind: 'in' });
  });

  it('lets in a genuine ticket bought or sent on after the list came', () => {
    expect(check(door(), codeFor(ticket(9)), undefined)).toEqual({ kind: 'in', ticket: undefined, typeName: 'Standing' });
    expect(check(door(), codeFor(tickets[0], 2), undefined)).toMatchObject({ kind: 'in', ticket: tickets[0] });
  });

  it('keeps tickets to the entrances that admit them', () => {
    expect(check(door(), codeFor(tickets[0]), lounge)).toMatchObject({ kind: 'wrong_entrance', ticket: tickets[0] });
    expect(check(door(), codeFor(tickets[3]), lounge)).toMatchObject({ kind: 'in', typeName: 'VIP' });
  });
});

describe('applySync', () => {
  it('takes in earlier check-ins from other devices, drops refused scans and keeps scans made meanwhile', () => {
    let d = admit(door(), codeFor(tickets[0]), undefined, 'phone-a', new Date('2027-07-01T18:00:00Z'));
    d = admit(d, codeFor(tickets[1], 2), undefined, 'phone-a', new Date('2027-07-01T18:01:00Z'));
    const sent = d.pending;
    // While the sync runs, another ticket is scanned here.
    const meanwhile = admit(d, codeFor(tickets[3]), lounge, 'phone-a', new Date('2027-07-01T18:02:00Z'));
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
  it('keeps the check-ins of scans not sent yet', () => {
    const d = admit(door(), codeFor(tickets[0]), undefined, 'phone-a');
    const fresh = applyDownload('org', { ...list, cursor: 3, check_ins: [] }, d);
    expect(fresh.pending).toHaveLength(1);
    expect(fresh.checkIns[tickets[0].id]).toBeDefined();
    expect(fresh.cursor).toBe(3);
  });
});
