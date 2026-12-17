import { useCallback, useEffect, useState } from 'react';

import { api, type MyTicket } from './api/client';
import { loadSaved, save, savedGeneration } from './saved';
import { useSession } from './session';

export type Tickets = {
  /** undefined until the saved ones or the API's have arrived. */
  tickets: MyTicket[] | undefined;
  /** When the tickets shown were fetched. */
  savedAt: string | undefined;
  /** The last fetch failed, so the saved tickets are shown. */
  offline: boolean;
  refreshing: boolean;
  refresh(): Promise<void>;
};

/**
 * The signed-in person's tickets: the saved ones at once, then the API's, which are saved for the
 * next time there's no connection.
 */
export function useMyTickets(): Tickets {
  const { token, signOut } = useSession();
  const [state, setState] = useState<Omit<Tickets, 'refresh'>>({ tickets: undefined, savedAt: undefined, offline: false, refreshing: true });

  const fetchTickets = useCallback(async () => {
    if (!token) return;
    const asOf = savedGeneration();
    try {
      const { data, response } = await api.GET('/me/tickets', { headers: { Authorization: `Bearer ${token}` } });
      if (data) {
        const savedAt = new Date().toISOString();
        await save({ tickets: data, savedAt }, asOf);
        return setState({ tickets: data, savedAt, offline: false, refreshing: false });
      }
      if (response.status === 401) return signOut();
    } catch {
      // No connection: the saved tickets stay.
    }
    setState((s) => ({ ...s, offline: true, refreshing: false }));
  }, [token, signOut]);

  const refresh = useCallback(async () => {
    setState((s) => ({ ...s, refreshing: true }));
    await fetchTickets();
  }, [fetchTickets]);

  useEffect(() => {
    // The saved tickets show at once; the API's replace them when they come.
    loadSaved().then(({ tickets, savedAt }) => {
      if (tickets) setState((s) => (s.tickets ? s : { ...s, tickets, savedAt }));
      return fetchTickets();
    });
  }, [fetchTickets]);

  return { ...state, refresh };
}

/** One saved ticket, for its own screen, which works offline. */
export function useSavedTicket(id: string): MyTicket | null | undefined {
  const [ticket, setTicket] = useState<MyTicket | null | undefined>(undefined);
  useEffect(() => {
    loadSaved().then(({ tickets }) => setTicket(tickets?.find((t) => t.id === id) ?? null));
  }, [id]);
  return ticket;
}
