import { File, Paths } from 'expo-file-system';

import type { MyTicket, User } from './api/client';

/** What the app keeps on the phone so tickets open with no connection. */
export type Saved = { user?: User; tickets?: MyTicket[]; savedAt?: string };

// In the app's own documents folder, which only the app can read.
const file = () => new File(Paths.document, 'doorline-saved.json');

export async function loadSaved(): Promise<Saved> {
  try {
    const f = file();
    return f.exists ? (JSON.parse(await f.text()) as Saved) : {};
  } catch {
    return {};
  }
}

export async function save(patch: Saved): Promise<void> {
  await file().write(JSON.stringify({ ...(await loadSaved()), ...patch }));
}

/** Forgets everything saved, as signing out should. */
export function clearSaved(): void {
  const f = file();
  if (f.exists) f.delete();
}
