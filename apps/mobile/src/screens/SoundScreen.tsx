import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, Image, ActivityIndicator, Alert, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../context/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { getSound, setSoundSaved, soundVideos, formatTime, SoundDetail } from '../data/soundsApi';
import type { PerformanceItem, StreamItem } from '../data/exploreStream';

const COLUMNS = 3;
const GAP = 2;

// One sound: hear it, see the videos made with it, keep it, and make your own.
export default function SoundScreen({ navigation, route }: any) {
  const songId: string = route?.params?.songId;
  const { theme } = useTheme();
  const { COLORS } = theme;
  const { width } = useWindowDimensions();
  const tile = (Math.min(width, 560) - GAP * (COLUMNS - 1)) / COLUMNS;

  const [sound, setSound] = useState<SoundDetail | null>(null);
  const [videos, setVideos] = useState<PerformanceItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const player = useAudioPlayer(sound ? { uri: sound.audioUrl } : null);
  const status = useAudioPlayerStatus(player);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [detail, page] = await Promise.all([getSound(songId), soundVideos(songId)]);
      setSound(detail);
      setVideos(page.performances);
      setCursor(page.nextCursor);
    } catch (e: any) {
      setError(e?.message || 'Something went wrong.');
    }
  }, [songId]);

  // Reload on return, so a video just posted shows up. Stop the sound on leaving.
  useFocusEffect(useCallback(() => {
    load();
    return () => { try { player.pause(); } catch { /* already released */ } };
  }, [load, player]));

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await soundVideos(songId, cursor);
      setVideos((prev) => [...prev, ...page.performances]);
      setCursor(page.nextCursor);
    } catch {
      // Keep what is shown; scrolling again retries.
    } finally {
      setLoadingMore(false);
    }
  };

  const togglePlay = () => {
    if (status.playing) { player.pause(); return; }
    if (status.didJustFinish) void player.seekTo(0);
    player.play();
  };

  const toggleSaved = async () => {
    if (!sound) return;
    const saved = !sound.saved;
    setSound({ ...sound, saved });
    try {
      await setSoundSaved(sound.id, saved);
    } catch (e: any) {
      setSound({ ...sound, saved: !saved });
      Alert.alert('Not saved', e?.message || 'Please try again.');
    }
  };

  const use = () => {
    if (!sound) return;
    player.pause();
    navigation.navigate('MultiClipCapture', { sound });
  };

  const useInStory = () => {
    if (!sound) return;
    player.pause();
    navigation.navigate('CreateStory', { pickedSong: sound });
  };

  const open = (video: PerformanceItem) => {
    player.pause();
    const items: StreamItem[] = videos.map((v) => ({ kind: 'performance', key: `pf-${v.id}`, data: v }));
    navigation.navigate('ImmersiveFeed', { items, initialKey: `pf-${video.id}`, finite: true });
  };

  const styles = useThemedStyles(({ COLORS, RADIUS, SPACING }) => ({
    container: { flex: 1, backgroundColor: COLORS.background },
    column: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm },
    roundBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surfaceElevated, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'center', alignItems: 'center' },
    headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text },
    hero: { flexDirection: 'row', gap: 14, paddingHorizontal: SPACING.lg, paddingTop: SPACING.sm },
    disc: { width: 92, height: 92, borderRadius: RADIUS.lg, backgroundColor: COLORS.primary, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
    cover: { position: 'absolute', width: '100%', height: '100%' },
    title: { fontSize: 18, fontWeight: '800', color: COLORS.text },
    artist: { fontSize: 14, color: COLORS.text, marginTop: 2 },
    meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 4 },
    actions: { flexDirection: 'row', gap: 10, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md },
    useBtn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary, borderRadius: RADIUS.md, paddingVertical: 14 },
    useText: { color: '#fff', fontWeight: '800', fontSize: 15 },
    sideBtn: { width: 52, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceElevated, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'center', alignItems: 'center' },
    tile: { backgroundColor: COLORS.surfaceElevated, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
    likes: { position: 'absolute', left: 6, bottom: 4, flexDirection: 'row', alignItems: 'center', gap: 3 },
    likesText: { color: '#fff', fontSize: 11, fontWeight: '700' },
    empty: { alignItems: 'center', paddingTop: 40, paddingHorizontal: SPACING.xl, gap: 10 },
    emptyText: { color: COLORS.textMuted, textAlign: 'center', fontSize: 14 },
    retry: { color: COLORS.primary, fontWeight: '700' },
  }));

  const header = (
    <View style={styles.header}>
      <TouchableOpacity style={styles.roundBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={22} color={COLORS.text} />
      </TouchableOpacity>
      <Text style={styles.headerTitle}>Sound</Text>
      <View style={{ width: 40 }} />
    </View>
  );

  if (!sound) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.column}>
          {header}
          {error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{error}</Text>
              <TouchableOpacity onPress={load}><Text style={styles.retry}>Try again</Text></TouchableOpacity>
            </View>
          ) : (
            <ActivityIndicator color={COLORS.text} style={{ marginTop: 40 }} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.column}>
        {header}
        <FlatList
          data={videos}
          keyExtractor={(v) => v.id}
          numColumns={COLUMNS}
          columnWrapperStyle={{ gap: GAP }}
          contentContainerStyle={{ gap: GAP, paddingBottom: 32 }}
          onEndReached={loadMore}
          onEndReachedThreshold={0.5}
          ListHeaderComponent={(
            <View>
              <View style={styles.hero}>
                <TouchableOpacity style={styles.disc} onPress={togglePlay} accessibilityLabel={status.playing ? 'Pause sound' : 'Play sound'}>
                  {sound.coverUrl ? <Image source={{ uri: sound.coverUrl }} style={styles.cover} /> : null}
                  <Ionicons name={status.playing ? 'pause' : 'play'} size={36} color="#fff" />
                </TouchableOpacity>
                <View style={{ flex: 1, justifyContent: 'center' }}>
                  <Text style={styles.title} numberOfLines={2}>{sound.title}</Text>
                  <Text style={styles.artist} numberOfLines={1}>{sound.artistName}</Text>
                  <Text style={styles.meta}>
                    {formatTime(sound.durationSeconds * 1000)} · {sound.videoCount} {sound.videoCount === 1 ? 'video' : 'videos'}
                    {sound.uploadedBy ? ` · added by @${sound.uploadedBy.username}` : ''}
                  </Text>
                </View>
              </View>
              <View style={styles.actions}>
                <TouchableOpacity style={styles.useBtn} onPress={use}>
                  <Ionicons name="videocam" size={18} color="#fff" />
                  <Text style={styles.useText}>Use this sound</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.sideBtn} onPress={useInStory} accessibilityLabel="Use in a story">
                  <Ionicons name="add-circle-outline" size={22} color={COLORS.text} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.sideBtn} onPress={toggleSaved} accessibilityLabel={sound.saved ? 'Remove from saved' : 'Save sound'}>
                  <Ionicons name={sound.saved ? 'bookmark' : 'bookmark-outline'} size={22} color={sound.saved ? COLORS.primary : COLORS.text} />
                </TouchableOpacity>
              </View>
            </View>
          )}
          ListEmptyComponent={(
            <View style={styles.empty}>
              <Ionicons name="videocam-outline" size={34} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>No videos yet. Be the first to make one with this sound.</Text>
            </View>
          )}
          ListFooterComponent={loadingMore ? <ActivityIndicator color={COLORS.text} style={{ marginTop: 12 }} /> : null}
          renderItem={({ item }) => (
            <TouchableOpacity style={[styles.tile, { width: tile, height: tile * 1.6 }]} onPress={() => open(item)}>
              {item.thumbnailUrl ? (
                <Image source={{ uri: item.thumbnailUrl }} style={styles.cover} />
              ) : (
                <Ionicons name="play" size={24} color={COLORS.textMuted} />
              )}
              <View style={styles.likes}>
                <Ionicons name="heart" size={11} color="#fff" />
                <Text style={styles.likesText}>{item.likeCount}</Text>
              </View>
            </TouchableOpacity>
          )}
        />
      </View>
    </SafeAreaView>
  );
}
