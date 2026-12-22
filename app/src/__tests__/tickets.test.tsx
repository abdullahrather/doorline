import * as Brightness from 'expo-brightness';
import { act, fireEvent, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';
import * as WebBrowser from 'expo-web-browser';

import { files } from '../test/fake-file-system';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  deleteItemAsync: jest.fn(async (key: string) => void mockStore.delete(key)),
}));
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));
jest.mock('expo-device', () => ({ deviceName: 'Mira’s Pixel', modelName: 'Pixel 9' }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-file-system', () => jest.requireActual('../test/fake-file-system'));
// The testing library's own mock of Reanimated comes out empty here, and is already loaded.
Object.assign(jest.requireMock('react-native-reanimated'), jest.requireActual('../test/fake-reanimated'));
jest.mock('expo-brightness', () => ({
  getBrightnessAsync: jest.fn(async () => 0.4),
  setBrightnessAsync: jest.fn(async () => undefined),
  restoreSystemBrightnessAsync: jest.fn(async () => undefined),
}));

// The phone's light or dark mode, light unless a test says otherwise.
const mockScheme = jest.fn((): 'light' | 'dark' => 'light');
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => mockScheme() }));

// The window's size, a phone's unless a test says otherwise.
const mockWindow = jest.fn(() => ({ width: 390, height: 844, scale: 3, fontScale: 1 }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockWindow() }));

const mira = { id: '0193', email: 'mira@example.com', name: 'Mira', locale: 'en', email_verified: true };
const ticket = {
  id: '01a2-ticket',
  name: 'Standing',
  code: 'AQGihfYz4H9avu1ifHyYMa4BooP2M9t62y2MjHyYMa4BooP2M9t62y2MjHyYMa4BooP2M9t62y2MjAAAAAQ',
  holder_name: 'Mira Kowalski',
  event: {
    slug: 'summer-jazz-abcdefgh',
    name: 'Summer Jazz',
    starts_at: '2027-07-01T17:00:00Z',
    ends_at: '2027-07-01T20:00:00Z',
    time_zone: 'Europe/Berlin',
    venue: { name: 'Harbour Hall', address: 'Kai 1', city: 'Hamburg' },
  },
};

let paths: string[];

/** Answers each API path with a status and body; null makes the call fail as with no connection. */
function api(answers: Record<string, [number, unknown?] | null>) {
  globalThis.fetch = jest.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    paths.push(path);
    const answer = answers[path];
    if (answer === null) throw new TypeError('Network request failed');
    const [status, body] = answer ?? [500];
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as jest.Mock;
}

const saved = () => JSON.parse([...files.values()][0] ?? '{}');

beforeEach(() => {
  mockStore.clear();
  files.clear();
  paths = [];
  jest.clearAllMocks();
  mockStore.set('doorline.session', 'stored-token');
  mockScheme.mockReturnValue('light');
  mockWindow.mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1 });
});

test('lists the tickets, keeps them on the phone, and shows one at full brightness', async () => {
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket]] });
  await renderRouter('./src/app');

  expect(await screen.findByText('Summer Jazz')).toBeOnTheScreen();
  expect(screen.getByText('Harbour Hall, Hamburg')).toBeOnTheScreen();
  await waitFor(() => expect(saved().tickets).toEqual([ticket]));
  expect(saved().user).toEqual(mira);

  await fireEvent.press(screen.getByRole('link', { name: /Summer Jazz/ }));
  expect(await screen.findByText('For Mira Kowalski')).toBeOnTheScreen();
  expect(screen.getByLabelText('Entry code')).toBeOnTheScreen();
  await waitFor(() => expect(Brightness.setBrightnessAsync).toHaveBeenCalledWith(1));

  // Leaving the ticket gives the screen its brightness back (Jest runs as iOS: the level from before).
  await fireEvent.press(screen.getByRole('button', { name: /Back/ }));
  await waitFor(() => expect(Brightness.setBrightnessAsync).toHaveBeenLastCalledWith(0.4));
});

test('opens the account page on the website, where data and deletion are', async () => {
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket]] });
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('link', { name: 'Your data and account' }));
  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('http://localhost:3000/en/account');
});

test('without a connection, the saved tickets open and say how old they are', async () => {
  files.set('file:///documents/doorline-saved.json', JSON.stringify({ user: mira, tickets: [ticket], savedAt: '2027-06-30T08:00:00Z' }));
  api({ '/me': null, '/me/tickets': null });
  await renderRouter('./src/app');

  expect(await screen.findByText('Summer Jazz')).toBeOnTheScreen();
  expect(await screen.findByText(/No connection. These are your tickets as of/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('link', { name: /Summer Jazz/ }));
  expect(await screen.findByLabelText('Entry code')).toBeOnTheScreen();
});

test('follows the phone into dark mode', async () => {
  mockScheme.mockReturnValue('dark');
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket]] });
  await renderRouter('./src/app');
  expect(await screen.findByText('Summer Jazz')).toHaveStyle({ color: '#F3F4F6' });
  expect(screen.getByText('My tickets')).toHaveStyle({ color: '#F3F4F6' });
  expect(screen.getByText('Harbour Hall, Hamburg')).toHaveStyle({ color: '#A7B0C0' });
});

/** The row the list puts side by side tickets in, if there is one around this element. */
function rowAround(element: ReturnType<typeof screen.getByText>) {
  for (let node = element.parent; node; node = node.parent) {
    const style = StyleSheet.flatten(node.props.style);
    if (style?.flexDirection === 'row' && style.gap === 12) return node;
  }
  return null;
}

test('on a tablet the tickets sit two side by side', async () => {
  const second = { ...ticket, id: '01a2-second', event: { ...ticket.event, slug: 'night-market-abcdefgh', name: 'Night Market' } };
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket, second]] });
  mockWindow.mockReturnValue({ width: 1024, height: 1366, scale: 2, fontScale: 1 });
  await renderRouter('./src/app');
  const row = rowAround(await screen.findByText('Summer Jazz'));
  expect(row).not.toBeNull();
  expect(within(row!).getByText('Night Market')).toBeOnTheScreen();
});

test('on a tablet an odd last ticket stays as wide as the others', async () => {
  const more = ['Night Market', 'Harbour Lights'].map((name, i) => ({ ...ticket, id: `01a2-more-${i}`, event: { ...ticket.event, slug: `more-${i}-abcdefgh`, name } }));
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket, ...more]] });
  mockWindow.mockReturnValue({ width: 1024, height: 1366, scale: 2, fontScale: 1 });
  await renderRouter('./src/app');
  await screen.findByText('Summer Jazz');
  // The width each ticket's cell may take, from the animated cell around its name.
  const widthOf = (name: string) => {
    for (let node = screen.getByText(name).parent; node; node = node.parent) {
      if (node.props.entering) return StyleSheet.flatten(node.props.style)?.maxWidth;
    }
  };
  // The content stops at 960 points; less 40 of padding and the 12 between the two columns, halved.
  expect(['Summer Jazz', 'Night Market', 'Harbour Lights'].map(widthOf)).toEqual([454, 454, 454]);
});

test('on a phone the tickets sit one under the other', async () => {
  const second = { ...ticket, id: '01a2-second', event: { ...ticket.event, slug: 'night-market-abcdefgh', name: 'Night Market' } };
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket, second]] });
  await renderRouter('./src/app');
  expect(rowAround(await screen.findByText('Summer Jazz'))).toBeNull();
});

test('with reduced motion, the tickets and the pass appear without moving', async () => {
  const fake = jest.requireMock('react-native-reanimated') as { reducedMotion: { on: boolean } };
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket]] });
  fake.reducedMotion.on = true;
  try {
    await renderRouter('./src/app');
    // Every element that was given an animation to enter with.
    type Node = { props: Record<string, unknown>; children: (Node | string)[] };
    const animated = () => {
      const found: Node[] = [];
      const walk = (node: Node | string) => {
        if (typeof node === 'string') return;
        if (node.props.entering !== undefined) found.push(node);
        node.children.forEach(walk);
      };
      walk(screen.root as unknown as Node);
      return found;
    };
    await screen.findByText('Summer Jazz');
    expect(animated()).toHaveLength(0);
    await fireEvent.press(screen.getByRole('link', { name: /Summer Jazz/ }));
    expect(await screen.findByLabelText('Entry code')).toBeOnTheScreen();
    expect(animated()).toHaveLength(0);
  } finally {
    fake.reducedMotion.on = false;
  }
});

test('says where tickets come from when there are none', async () => {
  api({ '/me': [200, mira], '/me/tickets': [200, []] });
  await renderRouter('./src/app');

  expect(await screen.findByText('No tickets yet')).toBeOnTheScreen();
  expect(screen.getByText(/Tickets you buy with mira@example.com/)).toBeOnTheScreen();
});

test('signing out forgets the saved tickets', async () => {
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket]], '/auth/logout': [204] });
  await renderRouter('./src/app');
  await waitFor(() => expect(saved().tickets).toHaveLength(1));

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  expect(files.size).toBe(0);
});

test('an expired session met while fetching tickets signs out', async () => {
  api({ '/me': [200, mira], '/me/tickets': [401, { code: 'unauthenticated', message: '…' }], '/auth/logout': [401] });
  await renderRouter('./src/app');

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  await act(async () => undefined);
  expect(mockStore.size).toBe(0);
});

test('tickets that arrive after signing out are not kept', async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = false;
  api({ '/me': [200, mira], '/me/tickets': [200, [ticket]], '/auth/logout': [204] });
  const answer = globalThis.fetch as jest.Mock;
  globalThis.fetch = jest.fn(async (request: Request) => {
    if (new URL(request.url).pathname === '/me/tickets') {
      asked = true;
      await held;
    }
    return answer(request);
  }) as jest.Mock;
  await renderRouter('./src/app');
  await waitFor(() => expect(asked).toBe(true));

  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  // Timers are fake here, so the late answer is let through promise by promise.
  await act(async () => {
    release();
    for (let i = 0; i < 100; i++) await Promise.resolve();
  });
  expect(files.size).toBe(0);
});

test('a seated ticket shows its seat in the list and on the pass', async () => {
  const seated = { ...ticket, seat: { section: 'Stalls', row: 'H', number: '1', kind: 'wheelchair' } };
  api({ '/me': [200, mira], '/me/tickets': [200, [seated]] });
  await renderRouter('./src/app');
  expect(await screen.findByText('Stalls · Row H, Seat 1 · Wheelchair space')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('link', { name: /Summer Jazz/ }));
  expect(await screen.findByText('For Mira Kowalski')).toBeOnTheScreen();
  expect(screen.getByText('Stalls · Row H, Seat 1 · Wheelchair space')).toBeOnTheScreen();
});
