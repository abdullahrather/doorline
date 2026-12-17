import { File, Paths } from 'expo-file-system';

import type { MyTicket, User } from './api/client';

/** What the app keeps on the phone so tickets open with no connection. */
export type Saved = {
  user?: User;
  tickets?: MyTicket[];
  savedAt?: string;
  /** Events whose door lists are on the phone. */
  doors?: string[];
  /** This phone's name in check-ins. */
  deviceId?: string;
};

// In the app's own documents folder, which only the app can read.
const file = () => new File(Paths.document, 'doorline-saved.json');

/** Where an event's door list is kept. */
export const doorFile = (eventId: string) => new File(Paths.document, `doorline-door-${eventId}.json`);

export async function loadSaved(): Promise<Saved> {
  try {
    const f = file();
    return f.exists ? (JSON.parse(await f.text()) as Saved) : {};
  } catch {
    return {};
  }
}

// Writes run one at a time, so one can't overwrite another's change. Clearing starts a new
// generation: a save asked for in an older one, such as tickets fetched before signing out, is dropped.
let queue: Promise<unknown> = Promise.resolve();
let generation = 0;

function inTurn(task: () => Promise<void>): Promise<void> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

/** The generation to pass to save for data that takes a while to arrive. */
export function savedGeneration(): number {
  return generation;
}

/** Saves patch over what is saved, unless what's saved was cleared since asOf. */
export function save(patch: Saved, asOf = generation): Promise<void> {
  return inTurn(async () => {
    if (asOf !== generation) return;
    await file().write(JSON.stringify({ ...(await loadSaved()), ...patch }));
  });
}

/** Saves an event's door list, unless what's saved was cleared since asOf. */
export function saveDoorList(eventId: string, content: string, asOf = generation): Promise<void> {
  return inTurn(async () => {
    if (asOf !== generation) return;
    await doorFile(eventId).write(content);
    const saved = await loadSaved();
    const doors = saved.doors ?? [];
    if (!doors.includes(eventId)) await file().write(JSON.stringify({ ...saved, doors: [...doors, eventId] }));
  });
}

/** Forgets everything saved, door lists included, as signing out should. */
export function clearSaved(): Promise<void> {
  generation++;
  return inTurn(async () => {
    const { doors = [] } = await loadSaved();
    for (const f of [file(), ...doors.map(doorFile)]) {
      if (f.exists) f.delete();
    }
  });
}
