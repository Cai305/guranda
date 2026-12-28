import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Analysis } from './analysis';

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const keyFor = (sans: string[]) => `chess.analysis.v1.${hash(sans.join(' '))}.${sans.length}`;

export async function loadCachedAnalysis(sans: string[]): Promise<Analysis | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(sans));
    if (!raw) return null;
    const a = JSON.parse(raw) as Analysis;
    return a?.v === 1 && a.moves?.length === sans.length ? a : null;
  } catch { return null; }
}

export async function saveCachedAnalysis(sans: string[], a: Analysis) {
  try { await AsyncStorage.setItem(keyFor(sans), JSON.stringify(a)); } catch { /* ignore */ }
}
