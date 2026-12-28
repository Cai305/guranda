import React from 'react';
import { View, Text, TouchableOpacity, StyleProp, ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { SeriesCard, SeriesEntry, SeriesItemRef, mediaUrl, modeLabel } from '../../data/seriesApi';
import { fetchApi } from '../../utils/api';
import type { StreamItem } from '../../data/exploreStream';
import type { VideoMeta } from '../../components/VideoCard';

export function fmtDuration(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export function Thumb({
  uri, width, height, radius = 12, icon = 'film', style,
}: { uri?: string | null; width: number | string; height: number; radius?: number; icon?: string; style?: StyleProp<ViewStyle> }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <View style={[{ width: width as any, height, borderRadius: radius, overflow: 'hidden', backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' }, style]}>
      {uri ? (
        <ExpoImage source={{ uri: mediaUrl(uri) }} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={120} />
      ) : (
        <Ionicons name={icon as any} size={Math.min(28, height / 2)} color={COLORS.textMuted} />
      )}
    </View>
  );
}

export function ModeChip({ mode, tint }: { mode: SeriesCard['mode']; tint?: string }) {
  const { theme } = useTheme();
  const c = tint ?? theme.COLORS.primary;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', backgroundColor: c + '26', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
      <Ionicons name={mode === 'SERIAL' ? 'layers' : 'albums'} size={12} color={c} />
      <Text style={{ color: c, fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' }}>{modeLabel(mode)}</Text>
    </View>
  );
}

export function SeriesRow({ s, onPress }: { s: SeriesCard; onPress: () => void }) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const who = s.owner?.profile?.displayName || s.owner?.username;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`${s.title}, ${modeLabel(s.mode)}, ${s.count} parts, by ${who}`}
      style={{ flexDirection: 'row', gap: 14, padding: 12, borderRadius: 18, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}
    >
      <Thumb uri={s.cover} width={112} height={78} radius={12} icon={s.mode === 'SERIAL' ? 'layers' : 'albums'} />
      <View style={{ flex: 1, justifyContent: 'center', gap: 5 }}>
        <ModeChip mode={s.mode} />
        <Text numberOfLines={2} style={{ color: COLORS.text, fontSize: 16, fontWeight: '800' }}>{s.title}</Text>
        <Text numberOfLines={1} style={{ color: COLORS.textMuted, fontSize: 12.5 }}>
          {s.count} {s.count === 1 ? 'part' : 'parts'} · @{s.owner?.username}{s.autoTag ? ` · #${s.autoTag}` : ''}{!s.isPublic ? ' · Private' : ''}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

// Turn a series' parts into what the full-screen feed plays. Photos and short
// videos are posts, which the feed needs in full, so they are fetched here.
export async function seriesToStream(entries: SeriesEntry[]): Promise<StreamItem[]> {
  const postIds = entries.filter((e) => e.type === 'POST' && e.post).map((e) => e.post!.id);
  const fetched = await Promise.all(
    postIds.map((id) => fetchApi(`/posts/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)),
  );
  const posts = new Map<string, any>(fetched.filter(Boolean).map((p: any) => [p.id, p]));
  const out: StreamItem[] = [];
  for (const e of entries) {
    if (e.type === 'VIDEO' && e.video) out.push({ kind: 'video', key: `v-${e.video.id}`, data: e.video as unknown as VideoMeta });
    else if (e.type === 'POST' && e.post && posts.has(e.post.id)) out.push({ kind: 'post', key: `p-${e.post.id}`, data: posts.get(e.post.id) });
  }
  return out;
}

export const keyOf = (e: { type: 'VIDEO' | 'POST'; video?: { id: string }; post?: { id: string } }) =>
  e.type === 'VIDEO' ? `v-${e.video!.id}` : `p-${e.post!.id}`;

export const refOf = (e: SeriesEntry): SeriesItemRef => ({ type: e.type, id: (e.type === 'VIDEO' ? e.video!.id : e.post!.id) });
