import AsyncStorage from '@react-native-async-storage/async-storage';

/** A bot game in progress, kept on the device so it can be resumed later. */
export interface BotGameSave {
  v: 1;
  botId: string;
  playerColor: 'w' | 'b';
  base: number;
  inc: number;
  takebacks: boolean;
  hintsLeft: number;
  /** The whole game as UCI moves from the starting position. */
  moves: string[];
  clockW: number;
  clockB: number;
  savedAt: number;
}

export interface BotRecordEntry { w: number; d: number; l: number }
export type BotRecords = Record<string, BotRecordEntry>;

export interface BotPrefs {
  color: 'w' | 'r' | 'b';
  base: number;
  inc: number;
  takebacks: boolean;
  hints: boolean;
}

const SAVE_KEY = 'chess.bot.save';
const RECORD_KEY = 'chess.bot.records';
const PREF_KEY = 'chess.bot.prefs';

export const DEFAULT_PREFS: BotPrefs = { color: 'r', base: 0, inc: 0, takebacks: true, hints: true };

export async function loadSavedBotGame(): Promise<BotGameSave | null> {
  try {
    const raw = await AsyncStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as BotGameSave;
    return s?.v === 1 && Array.isArray(s.moves) ? s : null;
  } catch { return null; }
}
export async function saveBotGame(s: BotGameSave) {
  try { await AsyncStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
export async function clearSavedBotGame() {
  try { await AsyncStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
}

export async function loadBotRecords(): Promise<BotRecords> {
  try {
    const raw = await AsyncStorage.getItem(RECORD_KEY);
    return raw ? (JSON.parse(raw) as BotRecords) : {};
  } catch { return {}; }
}
export async function recordBotResult(botId: string, result: 'w' | 'd' | 'l'): Promise<BotRecords> {
  const all = await loadBotRecords();
  const cur = all[botId] ?? { w: 0, d: 0, l: 0 };
  all[botId] = { ...cur, [result]: cur[result] + 1 };
  try { await AsyncStorage.setItem(RECORD_KEY, JSON.stringify(all)); } catch { /* ignore */ }
  return all;
}

export async function loadBotPrefs(): Promise<BotPrefs> {
  try {
    const raw = await AsyncStorage.getItem(PREF_KEY);
    return raw ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<BotPrefs>) } : DEFAULT_PREFS;
  } catch { return DEFAULT_PREFS; }
}
export async function saveBotPrefs(p: BotPrefs) {
  try { await AsyncStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}
