import createClient from 'openapi-fetch';

import type { components, paths } from './schema';

/** The Doorline API. Set EXPO_PUBLIC_API_URL to the computer's address when the app runs on a phone. */
export const api = createClient<paths>({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8200',
  // Looked up on each call, so tests can replace fetch.
  fetch: (request) => fetch(request),
});

/** The website, for the pages the app opens there, such as creating an account. */
export const webURL = process.env.EXPO_PUBLIC_WEB_URL ?? 'http://localhost:3000';

export type User = components['schemas']['User'];
export type MyTicket = components['schemas']['MyTicket'];
export type DoorList = components['schemas']['DoorList'];
export type DoorTicket = components['schemas']['DoorTicket'];
export type CheckIn = components['schemas']['CheckIn'];
export type Scan = components['schemas']['Scan'];
export type ScanSyncResult = components['schemas']['ScanSyncResult'];
export type Organisation = components['schemas']['Organisation'];
export type Event = components['schemas']['Event'];
