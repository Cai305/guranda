import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from '../utils/api';

export async function getAuthToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try { return localStorage.getItem('userToken'); } catch { return null; }
  }
  return SecureStore.getItemAsync('userToken');
}

/**
 * A socket to one of the game / mini-app namespaces (/ludo, /pool, /cards, …). The server takes the
 * player's identity (id, name, photo) from this login token and their saved profile — what the app
 * puts in a message's `userId` / `displayName` is ignored. The token is read on every (re)connect,
 * so a refreshed login is picked up.
 */
export function gameSocket(namespace: string): Socket {
  const ns = namespace.replace(/^\/+/, '');
  return io(`${API_BASE_URL}/${ns}`, {
    auth: (cb) => { getAuthToken().then((token) => cb(token ? { token } : {})).catch(() => cb({})); },
  });
}
