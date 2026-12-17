import { useCallback, useEffect, useRef, useState } from 'react';

import { api, type DoorTicket, type Event } from './api/client';
import {
  admit,
  applyDownload,
  applySync,
  check,
  checkTicket,
  deviceId,
  download,
  loadDoor,
  saveDoor,
  sync,
  type Door,
  type Problem,
  type Verdict,
} from './door';
import { loadSaved, savedGeneration } from './saved';
import { useSession } from './session';

/** How often a door device sends its scans and hears of other devices' check-ins. */
export const SYNC_EVERY_MS = 10_000;
/** Every so many syncs, the whole list comes again, with tickets sold since. */
const DOWNLOAD_EVERY = 30;

export type DoorState = {
  /** undefined while loading; null when the list isn't on the phone and couldn't be downloaded. */
  door: Door | null | undefined;
  online: boolean;
  /** The event is gone, or the person no longer belongs to its organisation. */
  gone: boolean;
  /** This phone's name in check-ins. */
  deviceId: string;
  /** Checks a scanned code at the entrance chosen and, when it lets someone in, records the check-in. */
  scan(code: string): Verdict | null;
  /** The same for a ticket found by name. */
  letIn(ticket: DoorTicket): Verdict | null;
  /** The entrance this phone checks tickets at; undefined for all of them. */
  chooseEntrance(entranceId: string | undefined): void;
};

/**
 * An event's door list on this phone: the saved one at once, then the server's. Scans are checked
 * here with no connection, kept, and sent every few seconds while there is one.
 */
export function useDoor(organisationId: string, eventId: string): DoorState {
  const { token, signOut } = useSession();
  const [door, setDoor] = useState<Door | null | undefined>(undefined);
  const [online, setOnline] = useState(true);
  const [gone, setGone] = useState(false);
  const [shownDevice, setShownDevice] = useState('');
  const latest = useRef<Door | null>(null);
  const device = useRef('');
  const busy = useRef(false);

  const keep = useCallback((next: Door, asOf?: number) => {
    latest.current = next;
    setDoor(next);
    void saveDoor(next, asOf);
  }, []);

  const failed = useCallback(
    ({ problem }: Problem) => {
      if (problem === 'signed_out') return void signOut();
      if (problem === 'gone') setGone(true);
      else setOnline(false);
      if (!latest.current) setDoor(null);
    },
    [signOut],
  );

  /** Sends the scans waiting and takes in other devices' check-ins; with full, downloads the list too. */
  const refresh = useCallback(
    async (full: boolean) => {
      if (!token || busy.current) return;
      busy.current = true;
      const asOf = savedGeneration();
      try {
        if (latest.current) {
          const answer = await sync(token, latest.current, device.current);
          if ('problem' in answer) return failed(answer);
          keep(applySync(latest.current, answer), asOf);
        }
        if (full || !latest.current) {
          const answer = await download(token, organisationId, eventId);
          if ('problem' in answer) return failed(answer);
          keep(applyDownload(organisationId, answer.list, latest.current), asOf);
        }
        setOnline(true);
      } finally {
        busy.current = false;
      }
    },
    [token, organisationId, eventId, failed, keep],
  );

  useEffect(() => {
    let ticks = 0;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      device.current = await deviceId();
      setShownDevice(device.current);
      const kept = await loadDoor(eventId);
      if (kept) {
        latest.current = kept;
        setDoor(kept);
      }
      await refresh(true);
      if (cancelled) return;
      timer = setInterval(() => void refresh(++ticks % DOWNLOAD_EVERY === 0), SYNC_EVERY_MS);
    })();
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [eventId, refresh]);

  /** Records the check-in when the verdict lets someone in. */
  const settle = useCallback(
    (verdict: Verdict) => {
      if (verdict.kind === 'in' && latest.current) {
        keep(admit(latest.current, verdict.entry, device.current));
        void refresh(false);
      }
      return verdict;
    },
    [keep, refresh],
  );

  const scan = useCallback((code: string) => (latest.current ? settle(check(latest.current, code)) : null), [settle]);
  const letIn = useCallback((ticket: DoorTicket) => (latest.current ? settle(checkTicket(latest.current, ticket)) : null), [settle]);
  const chooseEntrance = useCallback(
    (entranceId: string | undefined) => {
      if (latest.current) keep({ ...latest.current, entranceId });
    },
    [keep],
  );

  return { door, online, gone, deviceId: shownDevice, scan, letIn, chooseEntrance };
}

export type DoorEvent = { organisationId: string; organisation: string; event: Event };

/**
 * The events the person can check tickets for: published ones that haven't ended, in every
 * organisation they belong to, soonest first. With no connection, the ones on the phone.
 */
export function useDoorEvents(): { events: DoorEvent[] | undefined; offline: boolean } {
  const { token, signOut } = useSession();
  const [state, setState] = useState<{ events: DoorEvent[] | undefined; offline: boolean }>({ events: undefined, offline: false });

  useEffect(() => {
    if (!token) return;
    const headers = { Authorization: `Bearer ${token}` };
    (async () => {
      try {
        const { data: organisations, response } = await api.GET('/organisations', { headers });
        if (response.status === 401) return void signOut();
        if (!organisations) throw new Error('no organisations');
        const lists = await Promise.all(
          organisations.map(async (o) => {
            const { data } = await api.GET('/organisations/{organisationId}/events', { headers, params: { path: { organisationId: o.id } } });
            if (!data) throw new Error('no events');
            return data.map((event) => ({ organisationId: o.id, organisation: o.name, event }));
          }),
        );
        const now = Date.now();
        const events = lists
          .flat()
          .filter(({ event }) => event.status === 'published' && Date.parse(event.ends_at) > now)
          .sort((a, b) => Date.parse(a.event.starts_at) - Date.parse(b.event.starts_at));
        setState({ events, offline: false });
      } catch {
        const { doors = [] } = await loadSaved();
        const kept = (await Promise.all(doors.map(loadDoor))).filter((d): d is Door => d !== null);
        setState({ events: kept.map((d) => ({ organisationId: d.organisationId, organisation: '', event: d.list.event })), offline: true });
      }
    })();
  }, [token, signOut]);

  return state;
}

/** Whether the person belongs to an organisation, so can check tickets at a door; or has door lists here. */
export function useCanScan(): boolean {
  const { token } = useSession();
  const [can, setCan] = useState(false);
  useEffect(() => {
    if (!token) return;
    api
      .GET('/organisations', { headers: { Authorization: `Bearer ${token}` } })
      .then(({ data }) => data && setCan(data.length > 0))
      .catch(async () => setCan(((await loadSaved()).doors ?? []).length > 0));
  }, [token]);
  return can;
}
