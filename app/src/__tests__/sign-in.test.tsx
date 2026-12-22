import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

// The phone's secure storage and language, and the in-app browser.
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => void mockStore.set(key, value)),
  deleteItemAsync: jest.fn(async (key: string) => void mockStore.delete(key)),
}));
let mockLanguage = 'en';
jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: mockLanguage }] }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
jest.mock('expo-device', () => ({ deviceName: 'Mira’s Pixel', modelName: 'Pixel 9' }));
jest.mock('expo-file-system', () => jest.requireActual('../test/fake-file-system'));
// The testing library's own mock of Reanimated comes out empty here, and is already loaded.
Object.assign(jest.requireMock('react-native-reanimated'), jest.requireActual('../test/fake-reanimated'));

const mira = { id: '0193', email: 'mira@example.com', name: 'Mira', locale: 'en', email_verified: true };

type Call = { method: string; path: string; body: unknown; authorization: string | null };
let calls: Call[];

/** Answers each API path with a status and body, and records what was sent. */
function api(answers: Record<string, [number, unknown?]>) {
  globalThis.fetch = jest.fn(async (request: Request) => {
    const path = new URL(request.url).pathname;
    const text = await request.text();
    calls.push({
      method: request.method,
      path,
      body: text ? JSON.parse(text) : undefined,
      authorization: request.headers.get('authorization'),
    });
    const [status, body] = answers[path] ?? [500];
    return new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as jest.Mock;
}

async function signInWith(email: string, password: string) {
  await fireEvent.changeText(await screen.findByLabelText(/email|E-Mail/i), email);
  await fireEvent.changeText(screen.getByLabelText(/password|Passwort/i), password);
  await fireEvent.press(screen.getByRole('button', { name: /Sign in|Anmelden/ }));
}

beforeEach(() => {
  mockStore.clear();
  calls = [];
  mockLanguage = 'en';
  jest.clearAllMocks();
});

test('signs in, keeps the token in secure storage and shows their tickets', async () => {
  api({ '/auth/login': [200, { token: 'session-token', expires_at: '2027-01-13T10:00:00Z', user: mira }], '/me/tickets': [200, []] });
  await renderRouter('./src/app');
  await signInWith(' mira@example.com ', 'long enough pw');

  expect(await screen.findByText('My tickets')).toBeOnTheScreen();
  expect(await screen.findByText(/Tickets you buy with mira@example.com/)).toBeOnTheScreen();
  expect(calls[0]).toMatchObject({
    path: '/auth/login',
    body: { email: 'mira@example.com', password: 'long enough pw', device_name: 'Mira’s Pixel' },
  });
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('doorline.session', 'session-token');
});

test('says in German when the details are wrong', async () => {
  mockLanguage = 'de';
  api({ '/auth/login': [401, { code: 'invalid_credentials', message: '…' }] });
  await renderRouter('./src/app');
  await signInWith('mira@example.com', 'wrong password');

  expect(await screen.findByText('E-Mail-Adresse oder Passwort sind falsch.')).toBeOnTheScreen();
  expect(mockStore.size).toBe(0);
});

test('asks for both fields before calling the API', async () => {
  api({});
  await renderRouter('./src/app');
  await signInWith('', '');

  expect(await screen.findByText('Enter your email address and password.')).toBeOnTheScreen();
  expect(calls).toHaveLength(0);
});

test('offers a new confirmation link when the address is not confirmed', async () => {
  api({
    '/auth/login': [403, { code: 'email_not_verified', message: '…' }],
    '/auth/resend-verification': [202],
  });
  await renderRouter('./src/app');
  await signInWith('mira@example.com', 'long enough pw');

  await fireEvent.press(await screen.findByRole('button', { name: 'Send the link again' }));
  expect(await screen.findByText('If the address needs confirming, a new link is on its way.')).toBeOnTheScreen();
  expect(calls[1]).toMatchObject({ path: '/auth/resend-verification', body: { email: 'mira@example.com' } });
});

test('shows a general error without a connection', async () => {
  globalThis.fetch = jest.fn(async () => {
    throw new TypeError('Network request failed');
  }) as jest.Mock;
  await renderRouter('./src/app');
  await signInWith('mira@example.com', 'long enough pw');

  expect(await screen.findByText(/Something went wrong/)).toBeOnTheScreen();
});

test('opens creating an account on the website in the phone’s language', async () => {
  mockLanguage = 'de';
  api({});
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('link', { name: 'Konto anlegen' }));

  expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('http://localhost:3000/de/sign-up');
});

test('a stored session opens the tickets; signing out ends it', async () => {
  mockStore.set('doorline.session', 'stored-token');
  api({ '/me': [200, mira], '/me/tickets': [200, []], '/auth/logout': [204] });
  await renderRouter('./src/app');

  expect(await screen.findByText('My tickets')).toBeOnTheScreen();
  expect(calls[0]).toMatchObject({ path: '/me', authorization: 'Bearer stored-token' });

  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  expect(calls.find((c) => c.path === '/auth/logout')).toMatchObject({ authorization: 'Bearer stored-token' });
  expect(mockStore.size).toBe(0);
});

test('an expired stored session is removed and sign-in shows', async () => {
  mockStore.set('doorline.session', 'expired-token');
  api({ '/me': [401, { code: 'unauthenticated', message: '…' }] });
  await renderRouter('./src/app');

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  await waitFor(() => expect(mockStore.size).toBe(0));
});

test('without a connection, a stored session is kept for later', async () => {
  mockStore.set('doorline.session', 'stored-token');
  globalThis.fetch = jest.fn(async () => {
    throw new TypeError('Network request failed');
  }) as jest.Mock;
  await renderRouter('./src/app');

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
  expect(mockStore.get('doorline.session')).toBe('stored-token');
});

test('when the secure storage can’t be read, sign-in shows instead of a blank screen', async () => {
  jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('User interaction is not allowed.'));
  await renderRouter('./src/app');

  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeOnTheScreen();
});
