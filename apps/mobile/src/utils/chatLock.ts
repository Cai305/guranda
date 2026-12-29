import { useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { fetchApi } from './api';
import { invalidateCachedResponse } from './apiCache';

// Locked and hidden chats, on this device. The server decides who may read
// them; this keeps the unlock in memory only, and removes any copy of a
// protected chat that was cached before it was protected.

export type ChatPrivacyMode = 'LOCKED' | 'HIDDEN';

interface State {
  userId: string | null;
  hasPin: boolean;
  lockedCount: number;
  lockedUnread: number;
  protectedIds: string[];
  unlock: string | null;
  expiresAt: number;
}

const empty: State = { userId: null, hasPin: false, lockedCount: 0, lockedUnread: 0, protectedIds: [], unlock: null, expiresAt: 0 };
let state: State = empty;
const listeners = new Set<() => void>();

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

export const useChatPrivacy = () => useSyncExternalStore(subscribe, () => state, () => state);

export const unlockToken = () => (state.unlock && Date.now() < state.expiresAt ? state.unlock : null);

/** Headers for a request about a protected chat: the unlock, and nothing read from or written to the cache. */
export function protectedHeaders(): Record<string, string> {
  const token = unlockToken();
  return { 'Cache-Control': 'no-cache', ...(token ? { 'x-chat-unlock': token } : {}) };
}

export function lockNow() {
  if (state.unlock) set({ unlock: null, expiresAt: 0 });
}

// Leaving the app locks everything again.
AppState.addEventListener('change', (next) => {
  if (next === 'background') lockNow();
});

const storageKey = (userId: string) => `chatProtected:${userId}`;

async function forgetCopies(chatIds: string[]) {
  await Promise.all(
    ['/chats', ...chatIds.flatMap((id) => [`/chats/${id}/messages`, `/chats/${id}/pinned`])].map((path) =>
      invalidateCachedResponse(path).catch(() => {}),
    ),
  );
}

function remember(protectedIds: string[]) {
  set({ protectedIds });
  if (state.userId) AsyncStorage.setItem(storageKey(state.userId), JSON.stringify(protectedIds)).catch(() => {});
}

/** Learn what is protected, including anything locked from another device. */
export async function syncChatPrivacy(userId: string) {
  if (state.userId !== userId) {
    set({ ...empty, userId });
    const saved = await AsyncStorage.getItem(storageKey(userId)).catch(() => null);
    if (saved && state.userId === userId) set({ protectedIds: JSON.parse(saved) });
  }
  try {
    const res = await fetchApi('/chat-privacy', { headers: { 'Cache-Control': 'no-cache' } });
    if (!res.ok) return;
    const data = await res.json();
    if (state.userId !== userId) return;
    const fresh = data.protectedIds.filter((id: string) => !state.protectedIds.includes(id));
    const released = state.protectedIds.filter((id) => !data.protectedIds.includes(id));
    if (fresh.length || released.length) await forgetCopies([...fresh, ...released]);
    set({ hasPin: data.hasPin, lockedCount: data.lockedCount, lockedUnread: data.lockedUnread });
    remember(data.protectedIds);
  } catch {
    // Offline: what was saved last time still applies.
  }
}

/** The server said a chat is locked. */
export async function markProtected(chatId: string) {
  lockNow();
  await forgetCopies([chatId]);
  if (!state.protectedIds.includes(chatId)) remember([...state.protectedIds, chatId]);
}

async function send(path: string, method: string, body?: unknown) {
  const res = await fetchApi(path, {
    method,
    headers: protectedHeaders(),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
    throw new Error(message || 'Something went wrong. Try again.');
  }
  return data;
}

function opened(data: { token: string; expiresAt: string }) {
  set({ unlock: data.token, expiresAt: Date.parse(data.expiresAt), hasPin: true });
}

export async function unlockChats(pin: string) {
  opened(await send('/chat-privacy/unlock', 'POST', { pin }));
}

export async function setChatPin(input: { pin: string; currentPin?: string; password?: string }) {
  opened(await send('/chat-privacy/pin', 'POST', input));
}

export async function protectChat(chatId: string, mode: ChatPrivacyMode) {
  await send(`/chat-privacy/chats/${chatId}`, 'PUT', { mode });
  await forgetCopies([chatId]);
  if (state.userId) await syncChatPrivacy(state.userId);
}

export async function unprotectChat(chatId: string) {
  await send(`/chat-privacy/chats/${chatId}`, 'DELETE');
  await forgetCopies([chatId]);
  if (state.userId) await syncChatPrivacy(state.userId);
}

export const fetchProtectedChats = (): Promise<{ locked: any[]; hidden: any[] }> =>
  send('/chat-privacy/chats', 'GET');

// ── Fingerprint / face ────────────────────────────────────────────────────
// The PIN is kept in the device keystore, only if the user asks for it, and
// read back after a biometric check. Phones only: the web has neither.

const pinKey = (userId: string) => `chatPin.${userId}`;

export async function biometricsReady(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch {
    return false;
  }
}

export async function hasSavedPin(): Promise<boolean> {
  if (Platform.OS === 'web' || !state.userId) return false;
  return !!(await SecureStore.getItemAsync(pinKey(state.userId)).catch(() => null));
}

export async function savePinForBiometrics(pin: string) {
  if (Platform.OS !== 'web' && state.userId) await SecureStore.setItemAsync(pinKey(state.userId), pin);
}

export async function forgetSavedPin() {
  if (Platform.OS !== 'web' && state.userId) await SecureStore.deleteItemAsync(pinKey(state.userId)).catch(() => {});
}

/** False if the user cancelled. Throws if the saved PIN no longer works. */
export async function unlockWithBiometrics(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Unlock your chats',
    cancelLabel: 'Use PIN',
    // The phone's screen passcode is not enough: the chat PIN is the fallback.
    disableDeviceFallback: true,
  });
  if (!result.success || !state.userId) return false;
  const pin = await SecureStore.getItemAsync(pinKey(state.userId));
  if (!pin) return false;
  try {
    await unlockChats(pin);
  } catch (e: any) {
    if (/wrong pin/i.test(e?.message)) await forgetSavedPin();
    throw e;
  }
  return true;
}
