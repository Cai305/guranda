import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, ActivityIndicator, StyleSheet, BackHandler, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import type { PostDto } from '@mxit2/types';
import { FeedView } from '../../screens/discover/ImmersiveFeedScreen';
import LiveScreen from '../../screens/live/LiveScreen';
import ChallengesFeedScreen from '../../screens/ChallengesFeedScreen';
import SeriesHomeScreen from '../../screens/series/SeriesHomeScreen';
import { useTheme } from '../../context/ThemeContext';
import { fetchApi } from '../../utils/api';
import type { StreamItem } from '../../data/exploreStream';
import CreateSheet from './CreateSheet';

// Explore's front door: straight into one endless, full-screen stream that
// mixes long videos, short videos, photos, live streams, challenges, Sync
// clips, events and the occasional ad, one swipe at a time. The tabs on top
// switch in place, so the header and the bottom bar never disappear; search
// opens the classic Explore list (filters, posts and challenges as cards).

const STRIP_H = 46;

type Tab = 'following' | 'forYou' | 'live' | 'challenges' | 'series';
const TABS: { key: Tab; label: string }[] = [
  { key: 'following', label: 'Following' },
  { key: 'forYou', label: 'For You' },
  { key: 'live', label: 'Live' },
  { key: 'challenges', label: 'Challenges' },
  { key: 'series', label: 'Series' },
];

export interface BrowseOptions {
  search?: boolean;
  challenges?: boolean;
}

/** Posts from the people I follow, in the same full-screen pages. */
function FollowingFeed({ navigation, topInset }: { navigation: any; topInset: number }) {
  const [items, setItems] = useState<StreamItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const focused = useIsFocused();

  const load = useCallback(() => {
    setFailed(false);
    fetchApi('/posts/following?take=30', { headers: { 'Cache-Control': 'refresh' } })
      .then(async (res) => {
        const data = res.ok ? await res.json() : null;
        if (!Array.isArray(data)) throw new Error('unavailable');
        setItems((data as PostDto[]).map((post) => ({ key: `post-${post.id}`, kind: 'post', data: post }) as StreamItem));
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => { load(); }, [load]);

  // Coming back after following someone should show them.
  useEffect(() => {
    if (focused && items && !items.length) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  if (items?.length) return <FeedView navigation={navigation} items={items} embedded finite topInset={topInset} />;

  return (
    <View style={styles.empty}>
      {failed ? (
        <>
          <Text style={styles.emptyTitle}>Couldn't load your feed</Text>
          <TouchableOpacity style={styles.emptyBtn} onPress={load}><Text style={styles.emptyBtnText}>Try again</Text></TouchableOpacity>
        </>
      ) : !items ? (
        <ActivityIndicator color="#fff" size="large" />
      ) : (
        <>
          <Ionicons name="people-outline" size={48} color="rgba(255,255,255,0.7)" />
          <Text style={styles.emptyTitle}>Nothing from people you follow yet</Text>
          <Text style={styles.emptyText}>Tap the + on someone's picture in For You, and their posts show up here.</Text>
          <TouchableOpacity style={styles.emptyBtn} onPress={() => navigation.navigate('Chat', { screen: 'AddContact' })}>
            <Text style={styles.emptyBtnText}>Find people</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

export default function ForYouHome({ navigation, onBrowse }: { navigation: any; onBrowse: (options?: BrowseOptions) => void }) {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [tab, setTab] = useState<Tab>('forYou');
  const [creating, setCreating] = useState(false);
  const top = insets.top;
  // Five tabs have to fit a narrow phone without being cut off.
  const narrow = useWindowDimensions().width < 400;
  const focused = useIsFocused();

  // Android's back button goes to For You before it leaves Explore.
  useEffect(() => {
    if (Platform.OS !== 'android' || !focused || tab === 'forYou') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setTab('forYou'); return true; });
    return () => sub.remove();
  }, [focused, tab]);
  const onVideo = tab === 'forYou' || tab === 'following';
  const ink = onVideo ? '#fff' : COLORS.text;

  const header = (
    <View pointerEvents="box-none" style={[styles.strip, { top }, narrow && { paddingHorizontal: 4, gap: 2 }]}>
      <TouchableOpacity onPress={() => setCreating(true)} accessibilityLabel="Create" hitSlop={8} style={[styles.create, { backgroundColor: COLORS.primary }]}>
        <Ionicons name="add" size={22} color="#fff" />
      </TouchableOpacity>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={styles.tabs} accessibilityRole="tablist">
        {TABS.map((t) => {
          const active = t.key === tab;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setTab(t.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              hitSlop={{ top: 6, bottom: 6 }}
              style={[styles.tab, narrow && { paddingHorizontal: 4 }]}
            >
              <Text style={[styles.tabText, narrow && { fontSize: 13 }, { color: ink, opacity: active ? 1 : 0.65, fontWeight: active ? '800' : '600' }, onVideo && styles.shadow]}>{t.label}</Text>
              {active && <View style={[styles.underline, { backgroundColor: ink }]} />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <TouchableOpacity onPress={() => onBrowse({ search: true })} accessibilityLabel="Search Explore" hitSlop={8} style={styles.search}>
        <Ionicons name="search" size={22} color={ink} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {/* For You stays mounted underneath, so it keeps its place; it just stops playing. */}
      <FeedView navigation={navigation} embedded forYou topInset={top + STRIP_H} paused={tab !== 'forYou'} />

      {tab !== 'forYou' && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: onVideo ? '#000' : COLORS.background, paddingTop: onVideo ? 0 : top + STRIP_H }]}>
          {tab === 'following' && <FollowingFeed navigation={navigation} topInset={top + STRIP_H} />}
          {tab === 'live' && <LiveScreen navigation={navigation} embedded />}
          {tab === 'challenges' && <ChallengesFeedScreen navigation={navigation} embedded onPickChallenge={() => onBrowse({ challenges: true })} />}
          {tab === 'series' && <SeriesHomeScreen navigation={navigation} embedded />}
        </View>
      )}

      {onVideo && (
        <LinearGradient
          colors={['rgba(0,0,0,0.65)', 'rgba(0,0,0,0)']}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top + STRIP_H + 18 }}
          pointerEvents="none"
        />
      )}
      {header}
      <CreateSheet visible={creating} onClose={() => setCreating(false)} navigation={navigation} onChallenge={() => onBrowse({ challenges: true })} />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { position: 'absolute', left: 0, right: 0, height: STRIP_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 4 },
  create: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  search: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  tabs: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  tab: { paddingHorizontal: 6, height: 40, justifyContent: 'center' },
  tabText: { fontSize: 14 },
  shadow: { textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 },
  underline: { position: 'absolute', left: 6, right: 6, bottom: 3, height: 3, borderRadius: 2 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 12, backgroundColor: '#000' },
  emptyTitle: { color: '#fff', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: 'rgba(255,255,255,0.7)', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  emptyBtn: { backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 22, paddingVertical: 10, marginTop: 6 },
  emptyBtnText: { color: '#000', fontWeight: '800', fontSize: 14 },
});
