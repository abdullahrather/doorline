import { fromBase64Url, readCode } from '../lib/ticket-code';

// Signed by the server's tickets.Sign with the seed 0, 1, …, 31.
const key = 'A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg';
const code =
  'AQGihgUVb3ukpWcI9JxTG5gBooP2M9V3zpRwrXxg7HKrAaKD9jPrdnuUeZfZs-te4QAAAAObnMfMc6PoQCAkLWyl8ltHQtdvxirIPJ5h_76HZbPYabYv7GAzN73-xoOxs_LbCizMiBafhgJtONQU6w0H53oM';

describe('readCode', () => {
  it('reads a code the server signed', () => {
    expect(readCode(code, key)).toEqual({
      id: '01a28605-156f-7ba4-a567-08f49c531b98',
      eventId: '01a283f6-33d5-77ce-9470-ad7c60ec72ab',
      ticketTypeId: '01a283f6-33eb-767b-9479-97d9b3eb5ee1',
      version: 3,
    });
  });

  it('refuses a code changed by one character, signed with another key, or not a code at all', () => {
    const changed = code.slice(0, 60) + (code[60] === 'A' ? 'B' : 'A') + code.slice(61);
    expect(readCode(changed, key)).toBeNull();
    expect(readCode(code, 'O2onvM62pC1io6jQKm8Nc2UyFXcd4kOmOsBIoYtZ2ik')).toBeNull();
    expect(readCode('https://example.com/ticket', key)).toBeNull();
    expect(readCode('', key)).toBeNull();
    expect(readCode(code.slice(0, -4), key)).toBeNull();
  });
});

describe('fromBase64Url', () => {
  it('decodes without padding', () => {
    expect(Array.from(fromBase64Url('_-8')!)).toEqual([255, 239]);
    expect(fromBase64Url('a+b/')).toBeNull();
  });
});
