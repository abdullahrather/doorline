import { fromBase64Url, readCode } from '../lib/ticket-code';

// Signed by the server's tickets.Sign with the seed 0, 1, …, 31.
const key = 'A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg';
const code =
  'AQGihgUVb3ukpWcI9JxTG5gBooP2M9V3zpRwrXxg7HKrAaKD9jPrdnuUeZfZs-te4QAAAAObnMfMc6PoQCAkLWyl8ltHQtdvxirIPJ5h_76HZbPYabYv7GAzN73-xoOxs_LbCizMiBafhgJtONQU6w0H53oM';

// The same ticket with a seat, Parkett Süd C12.
const seated =
  'AgGihgUVb3ukpWcI9JxTG5gBooP2M9V3zpRwrXxg7HKrAaKD9jPrdnuUeZfZs-te4QAAAAMMUGFya2V0dCBTw7xkAUMCMTI3LTzT7mcFViRHz6bTJjMaKVTkaAa8-QuLrQT1LQvOq2--rhPVU49VIpRntFyJSf_-cxzX4f7dTxEPYQe5S_UM';

describe('readCode', () => {
  it('reads a code the server signed', () => {
    expect(readCode(code, key)).toEqual({
      id: '01a28605-156f-7ba4-a567-08f49c531b98',
      eventId: '01a283f6-33d5-77ce-9470-ad7c60ec72ab',
      ticketTypeId: '01a283f6-33eb-767b-9479-97d9b3eb5ee1',
      version: 3,
    });
  });

  it('reads the seat of a seated code the server signed (format 2)', () => {
    expect(readCode(seated, key)).toEqual({
      id: '01a28605-156f-7ba4-a567-08f49c531b98',
      eventId: '01a283f6-33d5-77ce-9470-ad7c60ec72ab',
      ticketTypeId: '01a283f6-33eb-767b-9479-97d9b3eb5ee1',
      version: 3,
      seat: { section: 'Parkett Süd', row: 'C', number: '12' },
    });
  });

  it('refuses a seated code changed by one character, cut short, or with a seat part running past its end', () => {
    // Byte 54 is the section's first letter.
    const changed = seated.slice(0, 72) + (seated[72] === 'A' ? 'B' : 'A') + seated.slice(73);
    expect(readCode(changed, key)).toBeNull();
    expect(readCode(seated.slice(0, -4), key)).toBeNull();
    const raw = Buffer.from(seated, 'base64url');
    raw[53] = 250;
    expect(readCode(raw.toString('base64url'), key)).toBeNull();
    const unknown = Buffer.from(code, 'base64url');
    unknown[0] = 3;
    expect(readCode(unknown.toString('base64url'), key)).toBeNull();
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
