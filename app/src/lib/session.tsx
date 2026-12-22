import * as Device from 'expo-device';
import * as SecureStore from 'expo-secure-store';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';

import { api, type User } from './api/client';
import { clearSaved, loadSaved, save, savedGeneration } from './saved';

/** Where the API session token is kept: the Keychain on iOS, the Keystore on Android. */
export const TOKEN_KEY = 'doorline.session';

/** What signing in can end in, besides success. */
export type SignInProblem = 'invalid_credentials' | 'email_not_verified' | 'rate_limited' | 'failed';

type Session = {
  /** undefined while the stored session is being checked, null when signed out. */
  user: User | null | undefined;
  /** The API session token while signed in. */
  token: string | null;
  signIn(email: string, password: string): Promise<SignInProblem | null>;
  signOut(): Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [token, setToken] = useState<string | null>(null);

  // On start, a stored token signs the person straight in while it's valid.
  useEffect(() => {
    (async () => {
      // A secure storage that can't be read counts as signed out, so sign-in shows instead of nothing.
      const stored = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
      if (!stored) return setUser(null);
      const asOf = savedGeneration();
      try {
        const { data, response } = await api.GET('/me', { headers: bearer(stored) });
        if (data) {
          setToken(stored);
          await save({ user: data }, asOf);
          return setUser(data);
        }
        if (response.status === 401) {
          await SecureStore.deleteItemAsync(TOKEN_KEY);
          await clearSaved();
        }
      } catch {
        // Offline: the person saved last time stays signed in, so their tickets still open.
        const { user: saved } = await loadSaved();
        if (saved) {
          setToken(stored);
          return setUser(saved);
        }
      }
      setUser(null);
    })();
  }, []);

  async function signIn(email: string, password: string): Promise<SignInProblem | null> {
    try {
      const { data, response } = await api.POST('/auth/login', {
        body: { email, password, device_name: Device.deviceName ?? Device.modelName ?? 'Phone' },
      });
      if (data) {
        await SecureStore.setItemAsync(TOKEN_KEY, data.token);
        // Whatever an earlier account saved goes first.
        await clearSaved();
        await save({ user: data.user });
        setToken(data.token);
        setUser(data.user);
        return null;
      }
      if (response.status === 401) return 'invalid_credentials';
      if (response.status === 403) return 'email_not_verified';
      if (response.status === 429) return 'rate_limited';
      return 'failed';
    } catch {
      return 'failed';
    }
  }

  async function signOut() {
    if (token) {
      // The token goes either way; without a connection the session ends when it expires.
      await api.POST('/auth/logout', { headers: bearer(token) }).catch(() => undefined);
    }
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await clearSaved();
    setToken(null);
    setUser(null);
  }

  return <SessionContext value={{ user, token, signIn, signOut }}>{children}</SessionContext>;
}

export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession must be used within a SessionProvider');
  return session;
}
