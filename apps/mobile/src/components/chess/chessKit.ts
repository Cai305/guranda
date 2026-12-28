import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { io, Socket } from 'socket.io-client';
import type { ChessCategory, ChessGameDto } from '@mxit2/types';
import { API_BASE_URL } from '../../utils/api';

export async function getAuthToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    try { return localStorage.getItem('userToken'); } catch { return null; }
  }
  return SecureStore.getItemAsync('userToken');
}

/** A chess socket that proves who it is with the login token. */
export async function connectChessSocket(): Promise<Socket> {
  const token = await getAuthToken();
  return io(`${API_BASE_URL}/chess`, {
    auth: token ? { token } : {},
    transports: ['websocket'],
    reconnection: true,
    reconnectionDelay: 400,
    reconnectionDelayMax: 3000,
  });
}

// ── clocks ────────────────────────────────────────────────────────────────

/** 10:05 · 0:42 · and tenths of a second once under ten seconds (0:09.4). */
export function formatClock(ms: number, untimed = false): string {
  if (untimed) return '∞';
  const clamped = Math.max(0, ms);
  if (clamped < 10_000) {
    const s = Math.floor(clamped / 1000);
    const t = Math.floor((clamped % 1000) / 100);
    return `0:0${s}.${t}`;
  }
  const total = Math.ceil(clamped / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

/** "10 min", "3|2", "30s" — how a time control is named on a button. */
export function controlLabel(baseSeconds: number, increment: number): string {
  if (baseSeconds <= 0) return 'No clock';
  const mins = baseSeconds / 60;
  const whole = Number.isInteger(mins);
  if (increment > 0) return `${whole ? mins : `${baseSeconds}s`}|${increment}`;
  return whole ? `${mins} min` : `${baseSeconds}s`;
}

export const CATEGORY_META: Record<ChessCategory, { label: string; icon: string; color: string }> = {
  bullet: { label: 'Bullet', icon: 'flash', color: '#F5B301' },
  blitz: { label: 'Blitz', icon: 'rocket', color: '#F59E0B' },
  rapid: { label: 'Rapid', icon: 'timer', color: '#7FB069' },
  untimed: { label: 'Casual', icon: 'infinite', color: '#94A3B8' },
};

export function categoryOf(base: number, inc: number): ChessCategory {
  if (base <= 0) return 'untimed';
  const est = base + 40 * inc;
  if (est < 180) return 'bullet';
  if (est < 600) return 'blitz';
  return 'rapid';
}

// ── result text ───────────────────────────────────────────────────────────

const REASON_TEXT: Record<string, string> = {
  checkmate: 'by checkmate',
  resignation: 'by resignation',
  timeout: 'on time',
  stalemate: 'by stalemate',
  agreement: 'by agreement',
  repetition: 'by repetition',
  insufficient: 'by insufficient material',
  fifty_move: 'by the 50-move rule',
  aborted: 'game aborted',
};

export function describeResult(game: ChessGameDto, myId?: string | null) {
  const reason = REASON_TEXT[game.endReason ?? ''] ?? '';
  if (game.status === 'aborted') return { title: 'Game aborted', sub: 'No rating change', tone: 'neutral' as const };
  if (game.status === 'draw') {
    const sub =
      game.endReason === 'timeout' ? 'Time ran out, but there was no way to mate' : reason ? `Draw ${reason}` : '';
    return { title: 'Draw', sub, tone: 'neutral' as const };
  }
  const whiteWon = game.status === 'white_won';
  const isPlayer = myId === game.whiteId || myId === game.blackId;
  if (!isPlayer) {
    return { title: whiteWon ? 'White won' : 'Black won', sub: reason, tone: 'neutral' as const };
  }
  const iWon = (whiteWon && myId === game.whiteId) || (!whiteWon && myId === game.blackId);
  // "White won on time" reads fine; for resignation say who resigned.
  const loser = whiteWon ? 'Black' : 'White';
  const sub =
    game.endReason === 'resignation'
      ? `${loser} resigned`
      : game.endReason === 'timeout'
        ? `${loser} ran out of time`
        : `${whiteWon ? 'White' : 'Black'} won ${reason}`.trim();
  return { title: iWon ? 'You won' : 'You lost', sub, tone: iWon ? ('win' as const) : ('loss' as const) };
}

// ── captured pieces / material ────────────────────────────────────────────

const VALUES: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };

/** Pieces each side has captured, and the material balance (positive = white ahead). */
export function materialFrom(fen: string) {
  const board = fen.split(' ')[0];
  const have = {
    w: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number>,
    b: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number>,
  };
  for (const ch of board) {
    const lower = ch.toLowerCase();
    if (!(lower in VALUES)) continue;
    have[ch === lower ? 'b' : 'w'][lower] += 1;
  }
  const missing = (side: 'w' | 'b') => {
    const out: string[] = [];
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      // Promotions can push a count past the starting number; clamp at zero.
      const n = Math.max(0, START[t] - have[side][t]);
      for (let i = 0; i < n; i++) out.push(t);
    }
    return out;
  };
  const score = (side: 'w' | 'b') =>
    Object.entries(have[side]).reduce((sum, [t, n]) => sum + VALUES[t] * n, 0);
  return {
    capturedByWhite: missing('b'), // Black's missing pieces
    capturedByBlack: missing('w'),
    balance: score('w') - score('b'),
  };
}

// ── board themes & sound preference (persisted) ───────────────────────────

export interface BoardTheme { id: string; name: string; light: string; dark: string; lastMove: string; }
export const BOARD_THEMES: BoardTheme[] = [
  { id: 'green', name: 'Green', light: '#EEEED2', dark: '#769656', lastMove: 'rgba(255, 235, 59, 0.45)' },
  { id: 'brown', name: 'Brown', light: '#F0D9B5', dark: '#B58863', lastMove: 'rgba(255, 235, 59, 0.45)' },
  { id: 'blue', name: 'Ice', light: '#DEE3E6', dark: '#8CA2AD', lastMove: 'rgba(255, 220, 90, 0.5)' },
  { id: 'purple', name: 'Violet', light: '#E8E0F0', dark: '#8877B3', lastMove: 'rgba(255, 220, 90, 0.5)' },
  { id: 'night', name: 'Night', light: '#8E9AAF', dark: '#3D4A66', lastMove: 'rgba(255, 220, 90, 0.4)' },
];
const THEME_KEY = 'chess.boardTheme';
const SOUND_KEY = 'chess.sound';

export async function loadBoardThemeId(): Promise<string> {
  try { return (await AsyncStorage.getItem(THEME_KEY)) || 'green'; } catch { return 'green'; }
}
export async function saveBoardThemeId(id: string) {
  try { await AsyncStorage.setItem(THEME_KEY, id); } catch { /* ignore */ }
}
export async function loadSoundOn(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(SOUND_KEY)) !== 'off'; } catch { return true; }
}
export async function saveSoundOn(on: boolean) {
  try { await AsyncStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* ignore */ }
}
