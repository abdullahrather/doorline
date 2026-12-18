import * as Haptics from 'expo-haptics';
import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import { router } from 'expo-router';
import { files } from '../test/fake-file-system';
import { publicKey, sign } from '../test/codes';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  deleteItemAsync: jest.fn(async (key: string) => void mockStore.delete(key)),
}));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('expo-device', () => ({ deviceName: 'Door phone', modelName: 'Pixel 9' }));
jest.mock('expo-file-system', () => jest.requireActual('../test/fake-file-system'));
Object.assign(jest.requireMock('react-native-reanimated'), jest.requireActual('../test/fake-reanimated'));
let mockUuids = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++mockUuids).padStart(12, '0')}` }));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(async () => undefined),
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));
const mockCamera: { props?: { onBarcodeScanned?: (scan: { data: string }) => void }; granted: boolean; request: jest.Mock } = {
  granted: true,
  request: jest.fn(),
};
jest.mock('expo-camera', () => {
  const { createElement } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    CameraView: (props: { onBarcodeScanned?: (scan: { data: string }) => void }) => {
      mockCamera.props = props;
      return createElement(View, { testID: 'camera' });
    },
    useCameraPermissions: () => [{ granted: mockCamera.granted }, mockCamera.request],
  };
});

const mira = { id: '0193', email: 'mira@example.com', name: 'Mira', locale: 'en', email_verified: true };
const org = '01a283f6-0000-7000-8000-00000000000a';
const ev = '01a283f6-33d5-77ce-9470-ad7c60ec72ab';
const standing = '01a283f6-0000-7000-8000-000000000001';
const guest = { id: '01a28605-0000-7000-8000-000000000001', ticket_type_id: standing, version: 1, status: 'valid', holder: 'Ada Lindqvist' };
const event = (id: string, name: string, status: string, ends: string) => ({
  id,
  slug: name.toLowerCase(),
  status,
  venue_id: '01a2',
  name,
  description: '',
  starts_at: '2027-07-01T17:00:00Z',
  ends_at: ends,
  time_zone: 'Europe/Berlin',
  currency: 'EUR',
  tax_rate_ppm: 0,
});
const list = {
  event: event(ev, 'Harbour Lights', 'published', '2027-07-01T23:00:00Z'),
  ticket_key: { algorithm: 'Ed25519', public_key: publicKey },
  ticket_types: [{ id: standing, name: 'Standing' }],
  entrances: [],
  tickets: [guest],
  check_ins: [],
  cursor: 0,
};
const code = sign({ id: guest.id, eventId: ev, ticketTypeId: standing, version: 1 });
const doorPath = `/organisations/${org}/events/${ev}/door`;

type Answer = [number, unknown?] | null | ((body: any) => [number, unknown?]);
let sent: { path: string; body: any }[];

/** Answers each API path; null fails as with no connection, a function answers from the body sent. */
function api(answers: Record<string, Answer>) {
  globalThis.fetch = jest.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    const text = await request.text();
    const body = text ? JSON.parse(text) : undefined;
    sent.push({ path, body });
    const answer = answers[path];
    if (answer === null) throw new TypeError('Network request failed');
    const [status, out] = typeof answer === 'function' ? answer(body) : (answer ?? [500]);
    return new Response(out === undefined ? null : JSON.stringify(out), { status, headers: { 'Content-Type': 'application/json' } });
  }) as jest.Mock;
}

/** The server's answer to a sync: every scan checks its ticket in. */
const syncAnswer = (body: any): [number, unknown] => {
  const checkIns = body.scans.map((s: any) => ({ ticket_id: s.ticket_id, scan_id: s.id, device_id: body.device_id, scanned_at: s.scanned_at }));
  return [200, { results: checkIns.map((c: any) => ({ scan_id: c.scan_id, result: 'checked_in', check_in: c })), check_ins: checkIns, cursor: body.cursor + checkIns.length }];
};

const scan = (data: string) => act(async () => mockCamera.props!.onBarcodeScanned!({ data }));
const savedDoor = () => JSON.parse(files.get(`file:///documents/doorline-door-${ev}.json`) ?? 'null');

beforeEach(() => {
  mockStore.clear();
  files.clear();
  sent = [];
  mockUuids = 0;
  mockCamera.granted = true;
  mockCamera.props = undefined;
  jest.clearAllMocks();
  mockStore.set('doorline.session', 'stored-token');
});

test('door staff pick an event and scan: in, then already used, and a forged code is refused', async () => {
  api({
    '/me': [200, mira],
    '/me/tickets': [200, []],
    '/organisations': [200, [{ id: org, name: 'Night Owl Concerts', role: 'door_staff' }]],
    [`/organisations/${org}/events`]: [
      200,
      [
        event(ev, 'Harbour Lights', 'published', '2027-07-01T23:00:00Z'),
        event('01a283f6-0000-7000-8000-0000000000d1', 'Draft Night', 'draft', '2027-08-01T23:00:00Z'),
        event('01a283f6-0000-7000-8000-0000000000d2', 'Last Winter', 'published', '2020-01-01T23:00:00Z'),
      ],
    ],
    [doorPath]: [200, list],
    [`${doorPath}/scans`]: syncAnswer,
  });
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('link', { name: 'Scan tickets' }));
  expect(await screen.findByText('Harbour Lights')).toBeOnTheScreen();
  expect(screen.queryByText('Draft Night')).toBeNull();
  expect(screen.queryByText('Last Winter')).toBeNull();
  await fireEvent.press(screen.getByRole('link', { name: /Harbour Lights/ }));

  expect(await screen.findByTestId('camera')).toBeOnTheScreen();
  expect(screen.getByText(/Online · 0 of 1 in/)).toBeOnTheScreen();
  await scan(code);
  expect(screen.getByText('Come in')).toBeOnTheScreen();
  expect(screen.getByText('Ada Lindqvist')).toBeOnTheScreen();
  expect(screen.getByText('Standing')).toBeOnTheScreen();
  expect(Haptics.notificationAsync).toHaveBeenLastCalledWith('success');
  await waitFor(() => expect(sent.filter((s) => s.path === `${doorPath}/scans` && s.body.scans.length === 1)).toHaveLength(1));
  await waitFor(() => expect(savedDoor().pending).toEqual([]));

  // The green screen goes by itself; the same code seen again at once is ignored, later it is used.
  await act(async () => jest.advanceTimersByTime(1600));
  expect(screen.queryByText('Come in')).toBeNull();
  await scan(code);
  expect(screen.queryByText('Already used')).toBeNull();
  await act(async () => jest.advanceTimersByTime(2600));
  await scan(code);
  expect(screen.getByText('Already used')).toBeOnTheScreen();
  expect(screen.getByText(/Checked in at \d\d:\d\d, on this phone/)).toBeOnTheScreen();
  expect(Haptics.notificationAsync).toHaveBeenLastCalledWith('error');

  // A problem stays until tapped.
  await act(async () => jest.advanceTimersByTime(5000));
  await fireEvent.press(screen.getByRole('button', { name: /Already used/ }));
  await scan(sign({ id: guest.id, eventId: ev, ticketTypeId: standing, version: 1 }, true));
  expect(screen.getByText('Not valid')).toBeOnTheScreen();
  expect(screen.getByText('This code isn’t a Doorline ticket.')).toBeOnTheScreen();
});

test('with no signal, the list on the phone checks tickets and the scans wait to be sent', async () => {
  files.set('file:///documents/doorline-saved.json', JSON.stringify({ user: mira, doors: [ev], deviceId: 'phone-a' }));
  files.set(
    `file:///documents/doorline-door-${ev}.json`,
    JSON.stringify({ organisationId: org, list, checkIns: {}, pending: [], cursor: 0, syncedAt: '2027-07-01T16:00:00Z' }),
  );
  api({ '/me': null, '/me/tickets': null, '/organisations': null, [doorPath]: null, [`${doorPath}/scans`]: null });
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('link', { name: 'Scan tickets' }));
  expect(await screen.findByText('No connection. These events are on this phone.')).toBeOnTheScreen();
  await fireEvent.press(await screen.findByRole('link', { name: /Harbour Lights/ }));
  expect(await screen.findByText(/Offline · 0 of 1 in/)).toBeOnTheScreen();

  await scan(code);
  expect(screen.getByText('Come in')).toBeOnTheScreen();
  expect(await screen.findByText(/Offline · 1 of 1 in · 1 to send/)).toBeOnTheScreen();
  await waitFor(() => expect(savedDoor().pending).toHaveLength(1));

  // The signal comes back: the next sync sends the scan.
  api({ [`${doorPath}/scans`]: syncAnswer, [doorPath]: [200, list] });
  await act(async () => jest.advanceTimersByTime(10_000));
  await waitFor(() => expect(savedDoor().pending).toEqual([]));
  expect(await screen.findByText(/Online · 1 of 1 in/)).toBeOnTheScreen();
});

test('leaving the scanner during its first download stops its syncing', async () => {
  api({ '/me': [200, mira], '/me/tickets': [200, []], '/organisations': [200, []], [`${doorPath}/scans`]: syncAnswer });
  const answered = globalThis.fetch as jest.Mock;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = jest.fn(async (request: Request) => {
    if (new URL(request.url).pathname === doorPath) {
      sent.push({ path: doorPath, body: undefined });
      await held;
      return new Response(JSON.stringify(list), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return answered(request);
  }) as jest.Mock;
  await renderRouter('./src/app', { initialUrl: `/door/${ev}?organisation=${org}` });
  await waitFor(() => expect(sent.some((s) => s.path === doorPath)).toBe(true));

  await act(async () => router.replace('/'));
  expect(await screen.findByText('My tickets')).toBeOnTheScreen();
  await act(async () => release());
  for (let i = 0; i < 6; i++) await act(async () => jest.advanceTimersByTime(10_000));
  expect(sent.filter((s) => s.path === `${doorPath}/scans`)).toEqual([]);
});

test('asks for the camera before scanning', async () => {
  mockCamera.granted = false;
  api({ '/me': [200, mira], '/me/tickets': [200, []], '/organisations': [200, []], [doorPath]: [200, list], [`${doorPath}/scans`]: syncAnswer });
  await renderRouter('./src/app', { initialUrl: `/door/${ev}?organisation=${org}` });

  await fireEvent.press(await screen.findByRole('button', { name: 'Allow the camera' }));
  expect(mockCamera.request).toHaveBeenCalled();
  expect(screen.queryByTestId('camera')).toBeNull();
});

test('signing out forgets the door lists', async () => {
  files.set('file:///documents/doorline-saved.json', JSON.stringify({ user: mira, doors: [ev] }));
  files.set(`file:///documents/doorline-door-${ev}.json`, JSON.stringify({ organisationId: org, list, checkIns: {}, pending: [], cursor: 0, syncedAt: '' }));
  api({ '/me': [200, mira], '/me/tickets': [200, []], '/organisations': [200, []], '/auth/logout': [204] });
  await renderRouter('./src/app');

  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  expect(files.size).toBe(0);
});

test('an entrance chosen on the phone turns other tickets away, and guests are found by name', async () => {
  const vip = '01a283f6-0000-7000-8000-000000000002';
  const lounge = '01a283f6-0000-7000-8000-0000000000e1';
  const jorg = { id: '01a28605-0000-7000-8000-000000000002', ticket_type_id: vip, version: 1, status: 'valid', holder: 'Jörg Müller' };
  const withLounge = {
    ...list,
    ticket_types: [...list.ticket_types, { id: vip, name: 'VIP' }],
    entrances: [{ id: lounge, name: 'VIP lounge', ticket_type_ids: [vip] }],
    tickets: [guest, jorg],
  };
  api({ '/me': [200, mira], '/me/tickets': [200, []], '/organisations': [200, []], [doorPath]: [200, withLounge], [`${doorPath}/scans`]: syncAnswer });
  await renderRouter('./src/app', { initialUrl: `/door/${ev}?organisation=${org}` });
  expect(await screen.findByTestId('camera')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: /Entrance.*All entrances/ }));
  await fireEvent.press(screen.getByRole('radio', { name: /VIP lounge/ }));
  expect(screen.getByRole('button', { name: /Entrance.*VIP lounge/ })).toBeOnTheScreen();
  await waitFor(() => expect(savedDoor().entranceId).toBe(lounge));

  await scan(code);
  expect(screen.getByText('Wrong entrance')).toBeOnTheScreen();
  expect(Haptics.notificationAsync).toHaveBeenLastCalledWith('warning');
  await fireEvent.press(screen.getByRole('button', { name: /Wrong entrance/ }));

  // Found by name, accents and case aside, and let in at the lounge.
  await fireEvent.press(screen.getByRole('button', { name: 'Find by name' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'jorg mull');
  expect(screen.queryByText('Ada Lindqvist')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: /Jörg Müller/ }));
  expect(screen.getByText('Come in')).toBeOnTheScreen();
  await waitFor(() => expect(sent.find((s) => s.path === `${doorPath}/scans` && s.body.scans.length === 1)?.body.scans[0]).toMatchObject({ ticket_id: jorg.id, entrance_id: lounge }));

  // Afterwards the list shows when they came in.
  await act(async () => jest.advanceTimersByTime(1600));
  await fireEvent.press(screen.getByRole('button', { name: 'Find by name' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'müller');
  expect(screen.getByText(/In at \d\d:\d\d/)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('Name'), 'nobody');
  expect(screen.getByText('Nobody on the guest list with that name.')).toBeOnTheScreen();
});

test('two phones that let the same ticket in offline both show it used once they sync', async () => {
  // This phone scanned the guest at 18:05 with no signal; another device had scanned them at 18:00.
  const mine = { id: '00000000-0000-4000-8000-0000000000aa', ticket_id: guest.id, version: 1, scanned_at: '2027-07-01T16:05:00.000Z' };
  files.set('file:///documents/doorline-saved.json', JSON.stringify({ user: mira, doors: [ev], deviceId: 'phone-a' }));
  files.set(
    `file:///documents/doorline-door-${ev}.json`,
    JSON.stringify({
      organisationId: org,
      list,
      checkIns: { [guest.id]: { ticket_id: guest.id, scan_id: mine.id, device_id: 'phone-a', scanned_at: mine.scanned_at } },
      pending: [mine],
      cursor: 0,
      syncedAt: '',
    }),
  );
  const earlier = { ticket_id: guest.id, scan_id: 'b-1', device_id: 'phone-b', scanned_at: '2027-07-01T16:00:00.000Z' };
  api({
    '/me': [200, mira],
    '/me/tickets': [200, []],
    '/organisations': [200, []],
    [doorPath]: [200, { ...list, check_ins: [earlier], cursor: 2 }],
    [`${doorPath}/scans`]: () => [200, { results: [{ scan_id: mine.id, result: 'already_used', check_in: earlier }], check_ins: [earlier], cursor: 2 }],
  });
  await renderRouter('./src/app', { initialUrl: `/door/${ev}?organisation=${org}` });

  await waitFor(() => expect(savedDoor().pending).toEqual([]));
  expect(savedDoor().checkIns[guest.id]).toEqual(earlier);
  await scan(code);
  expect(screen.getByText('Already used')).toBeOnTheScreen();
  expect(screen.getByText('Checked in at 18:00, on another device')).toBeOnTheScreen();
});

test('a seated ticket shows its seat on the result, for the usher', async () => {
  const seated = { ...guest, seat: { section: 'Stalls', row: 'C', number: '12', kind: 'standard' } };
  api({
    '/me': [200, mira],
    '/me/tickets': [200, []],
    '/organisations': [200, [{ id: org, name: 'Night Owl Concerts', role: 'door_staff' }]],
    [`/organisations/${org}/events`]: [200, [event(ev, 'Harbour Lights', 'published', '2027-07-01T23:00:00Z')]],
    [doorPath]: [200, { ...list, tickets: [seated] }],
    [`${doorPath}/scans`]: syncAnswer,
  });
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('link', { name: 'Scan tickets' }));
  await fireEvent.press(await screen.findByRole('link', { name: /Harbour Lights/ }));
  expect(await screen.findByTestId('camera')).toBeOnTheScreen();
  await scan(sign({ id: guest.id, eventId: ev, ticketTypeId: standing, version: 1, seat: { section: 'Stalls', row: 'C', number: '12' } }));
  expect(screen.getByText('Come in')).toBeOnTheScreen();
  expect(screen.getByText('Stalls · Row C, Seat 12')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: /^Come in\. Ada Lindqvist\. Stalls · Row C, Seat 12\. Standing\./ })).toBeOnTheScreen();
});
