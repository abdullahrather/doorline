import { loadSaved, save } from '../lib/saved';
import { files } from '../test/fake-file-system';

jest.mock('expo-file-system', () => jest.requireActual('../test/fake-file-system'));

beforeEach(() => files.clear());

test('saves made at the same time both stay', async () => {
  const user = { id: '0193', email: 'mira@example.com', name: 'Mira', locale: 'en' as const, email_verified: true };
  await Promise.all([save({ user }), save({ savedAt: '2027-06-30T08:00:00Z' })]);
  expect(await loadSaved()).toEqual({ user, savedAt: '2027-06-30T08:00:00Z' });
});
