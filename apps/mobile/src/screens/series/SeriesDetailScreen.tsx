import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import { ScreenShell, BigButton, Card } from '../platform/kit';
import {
  SeriesDetail, SeriesEntry, getSeries, followSeries, unfollowSeries, deleteSeries, removeFromSeries, reorderSeries, partLabel,
} from '../../data/seriesApi';
import { Thumb, ModeChip, fmtDuration, seriesToStream, keyOf } from './kit';

// One series: what it is, who made it, every part in order, and a single
// button that plays it. Owners can also reorder, remove, edit and delete.

export default function SeriesDetailScreen({ navigation, route }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const seriesId: string = route.params.seriesId;
  const [s, setS] = useState<SeriesDetail | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      setS(await getSeries(seriesId));
    } catch (e: any) {
      setError(e?.message || 'Could not open this series.');
    }
  }, [seriesId]);

  // Reload on every return, so adding parts in the editor shows up at once.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const play = async (startKey?: string) => {
    if (!s || busy) return;
    setBusy(true);
    try {
      const items = await seriesToStream(s.items);
      if (!items.length) { setError('Nothing in this series can be played yet.'); return; }
      navigation.navigate('ImmersiveFeed', { items, initialKey: startKey, finite: true });
    } finally {
      setBusy(false);
    }
  };

  const toggleFollow = async () => {
    if (!s) return;
    const next = !s.followedByMe;
    setS({ ...s, followedByMe: next, followers: s.followers + (next ? 1 : -1) });
    try {
      await (next ? followSeries(s.id) : unfollowSeries(s.id));
    } catch {
      load();
    }
  };

  const move = async (idx: number, dir: -1 | 1) => {
    if (!s) return;
    const manual = s.items.filter((i) => i.itemId);
    const ids = manual.map((i) => i.itemId as string);
    const from = ids.indexOf(s.items[idx].itemId as string);
    const to = from + dir;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to], ids[from]];
    try { setS(await reorderSeries(s.id, ids)); } catch (e: any) { setError(e?.message || 'Could not reorder.'); }
  };

  const remove = async (entry: SeriesEntry) => {
    if (!s || !entry.itemId) return;
    try { setS(await removeFromSeries(s.id, entry.itemId)); } catch (e: any) { setError(e?.message || 'Could not remove it.'); }
  };

  const doDelete = async () => {
    if (!s) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    try {
      await deleteSeries(s.id);
      navigation.goBack();
    } catch (e: any) {
      setError(e?.message || 'Could not delete it.');
      setConfirmDelete(false);
    }
  };

  if (!s) {
    return (
      <ScreenShell title="Series" onBack={() => navigation.goBack()}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          {error ? <Text style={{ color: COLORS.textMuted, textAlign: 'center', fontSize: 15 }}>{error}</Text> : <ActivityIndicator color={COLORS.primary} />}
        </View>
      </ScreenShell>
    );
  }

  const who = s.owner?.profile?.displayName || s.owner?.username;
  const first = s.items[0];
  const manualCount = s.items.filter((i) => i.itemId).length;

  return (
    <ScreenShell onBack={() => navigation.goBack()} title="">
      <ScrollView
        contentContainerStyle={{ paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={COLORS.primary} />}
      >
        <View style={{ marginHorizontal: 16 }}>
          <View>
            <Thumb uri={s.cover} width="100%" height={200} radius={22} icon={s.mode === 'SERIAL' ? 'layers' : 'albums'} />
            <LinearGradient colors={['transparent', 'rgba(0,0,0,0.55)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 90, borderBottomLeftRadius: 22, borderBottomRightRadius: 22 }} pointerEvents="none" />
            <View style={{ position: 'absolute', left: 14, bottom: 12 }}>
              <ModeChip mode={s.mode} tint="#fff" />
            </View>
          </View>

          <Text accessibilityRole="header" style={{ color: COLORS.text, fontSize: 26, fontWeight: '900', marginTop: 16 }}>{s.title}</Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('UserProfile', { userId: s.owner.id, username: s.owner.username, avatarUrl: s.owner.profile?.avatarUrl })}
            style={{ marginTop: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <Text style={{ color: COLORS.textMuted, fontSize: 14 }}>by <Text style={{ color: COLORS.text, fontWeight: '700' }}>{who}</Text></Text>
          </TouchableOpacity>
          {!!s.description && <Text style={{ color: COLORS.text, opacity: 0.85, fontSize: 15, lineHeight: 22, marginTop: 10 }}>{s.description}</Text>}
          <Text style={{ color: COLORS.textMuted, fontSize: 13, marginTop: 10 }}>
            {s.count} {s.count === 1 ? 'part' : 'parts'} · {s.followers} {s.followers === 1 ? 'follower' : 'followers'}
            {s.autoTag ? ` · grows with #${s.autoTag}` : ''}{!s.isPublic ? ' · Private' : ''}
          </Text>

          {!!error && <Text style={{ color: '#f87171', marginTop: 10, fontSize: 13 }}>{error}</Text>}

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <BigButton
              style={{ flex: 1 }}
              icon="play"
              busy={busy}
              disabled={!s.count}
              label={s.mode === 'SERIAL' ? 'Watch from start' : 'Play all'}
              onPress={() => play(first ? keyOf(first) : undefined)}
            />
            {!s.mine && (
              <BigButton
                ghost={s.followedByMe}
                icon={s.followedByMe ? 'checkmark' : 'add'}
                label={s.followedByMe ? 'Following' : 'Follow'}
                onPress={toggleFollow}
              />
            )}
          </View>

          {s.mine && (
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
              <BigButton ghost style={{ flex: 1 }} icon="create-outline" label="Edit" onPress={() => navigation.navigate('SeriesEdit', { seriesId: s.id })} />
              <BigButton ghost danger={confirmDelete} style={{ flex: 1 }} icon="trash-outline" label={confirmDelete ? 'Tap to confirm' : 'Delete'} onPress={doDelete} />
            </View>
          )}
        </View>

        <Text style={{ color: COLORS.textMuted, fontSize: 12, fontWeight: '800', letterSpacing: 0.7, textTransform: 'uppercase', marginHorizontal: 16, marginTop: 28, marginBottom: 10 }}>
          {s.mode === 'SERIAL' ? 'Parts, in order' : 'In this collection'}
        </Text>

        {s.items.length === 0 ? (
          <Card style={{ marginHorizontal: 16 }}>
            <Text style={{ color: COLORS.textMuted, fontSize: 14, lineHeight: 20 }}>
              {s.mine ? 'Nothing here yet. Tap Edit to add your videos and posts.' : 'Nothing here yet — check back soon.'}
            </Text>
          </Card>
        ) : (
          <View style={{ marginHorizontal: 16, gap: 10 }}>
            {s.items.map((e, idx) => {
              const isVideo = e.type === 'VIDEO' && e.video;
              const thumb = isVideo ? e.video!.thumbnailUrl : e.post?.media?.[0]?.thumbnailUrl ?? (e.post?.media?.[0]?.type === 'IMAGE' ? e.post.media[0].url : null);
              const title = isVideo ? e.video!.title : e.post?.content || 'Post';
              const sub = isVideo
                ? `Video · ${fmtDuration(e.video!.duration)}`
                : e.post?.media?.[0]?.type === 'VIDEO' ? 'Short video' : e.post?.media?.length ? 'Photo' : 'Post';
              return (
                <View key={e.itemId ?? `${e.type}-${idx}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder }}>
                  <TouchableOpacity
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
                    activeOpacity={0.8}
                    onPress={() => play(keyOf(e))}
                    accessibilityRole="button"
                    accessibilityLabel={`${partLabel(e.number, s.count, s.mode)}. ${title}. Play`}
                  >
                    <View style={{ width: 28, alignItems: 'center' }}>
                      <Text style={{ color: COLORS.textMuted, fontSize: 15, fontWeight: '800' }}>{e.number}</Text>
                    </View>
                    <Thumb uri={thumb} width={92} height={58} radius={10} icon={isVideo ? 'film' : 'image'} />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={2} style={{ color: COLORS.text, fontSize: 14.5, fontWeight: '700' }}>{title}</Text>
                      <Text numberOfLines={1} style={{ color: COLORS.textMuted, fontSize: 12, marginTop: 2 }}>{sub}{e.auto ? ' · added by tag' : ''}</Text>
                    </View>
                  </TouchableOpacity>
                  {s.mine && !!e.itemId && (
                    <View style={{ alignItems: 'center', gap: 2 }}>
                      <TouchableOpacity hitSlop={8} onPress={() => move(idx, -1)} disabled={idx === 0} accessibilityLabel="Move up" style={{ opacity: idx === 0 ? 0.25 : 1 }}>
                        <Ionicons name="chevron-up" size={20} color={COLORS.text} />
                      </TouchableOpacity>
                      <TouchableOpacity hitSlop={8} onPress={() => remove(e)} accessibilityLabel="Remove from series">
                        <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
                      </TouchableOpacity>
                      <TouchableOpacity hitSlop={8} onPress={() => move(idx, 1)} disabled={idx >= manualCount - 1} accessibilityLabel="Move down" style={{ opacity: idx >= manualCount - 1 ? 0.25 : 1 }}>
                        <Ionicons name="chevron-down" size={20} color={COLORS.text} />
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </ScreenShell>
  );
}
