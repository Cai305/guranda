import React, { useCallback, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { ScreenShell, BigButton } from '../platform/kit';
import { SeriesCard, getDiscoverSeries, getFollowingSeries, getMySeries } from '../../data/seriesApi';
import { SeriesRow } from './kit';

// Where series live: find ones worth following, see the ones you follow, and
// manage (or start) your own.

type Tab = 'discover' | 'following' | 'mine';
const TABS: { key: Tab; label: string }[] = [
  { key: 'discover', label: 'Discover' },
  { key: 'following', label: 'Following' },
  { key: 'mine', label: 'My series' },
];
const LOADERS: Record<Tab, () => Promise<SeriesCard[]>> = { discover: getDiscoverSeries, following: getFollowingSeries, mine: getMySeries };

/** `embedded`: shown inside Explore, under its tabs, so without its own header. */
export default function SeriesHomeScreen({ navigation, route, embedded = false }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [tab, setTab] = useState<Tab>(route?.params?.tab ?? 'discover');
  const [data, setData] = useState<Partial<Record<Tab, SeriesCard[]>>>({});
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (t: Tab) => {
    try {
      setError('');
      const rows = await LOADERS[t]();
      setData((d) => ({ ...d, [t]: rows }));
    } catch (e: any) {
      setError(e?.message || 'Could not load series.');
      setData((d) => ({ ...d, [t]: d[t] ?? [] }));
    }
  }, []);

  useFocusEffect(useCallback(() => { load(tab); }, [load, tab]));

  const rows = data[tab];
  const empty: Record<Tab, { title: string; text: string }> = {
    discover: { title: 'No series yet', text: 'When creators group their videos and posts into series, they show up here.' },
    following: { title: 'You are not following any series', text: 'Follow a series and you will be told when a new part lands.' },
    mine: { title: 'Start your first series', text: 'Group related videos and posts into a series people can follow, or a collection that grows on its own.' },
  };

  const newButton = (
    <TouchableOpacity
      onPress={() => navigation.navigate('SeriesEdit')}
      accessibilityLabel="Create a series"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.primary, borderRadius: 999, paddingHorizontal: 14, height: 38 }}
    >
      <Ionicons name="add" size={18} color="#fff" />
      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>{embedded ? 'New series' : 'New'}</Text>
    </TouchableOpacity>
  );

  return (
    <ScreenShell
      title={embedded ? undefined : 'Series'}
      onBack={embedded ? undefined : () => navigation.goBack()}
      edges={embedded ? [] : undefined}
      right={newButton}
    >
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 10 }}>
        {TABS.map((t) => (
          <TouchableOpacity
            key={t.key}
            onPress={() => setTab(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
            style={{ paddingHorizontal: 16, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: tab === t.key ? COLORS.primary : COLORS.glass, borderWidth: 1, borderColor: tab === t.key ? COLORS.primary : COLORS.glassBorder }}
          >
            <Text style={{ color: tab === t.key ? '#fff' : COLORS.textMuted, fontWeight: '700', fontSize: 14 }}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {rows === undefined ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={COLORS.primary} /></View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(s) => s.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: embedded ? 120 : 40, gap: 12, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(tab); setRefreshing(false); }} tintColor={COLORS.primary} />}
          renderItem={({ item }) => <SeriesRow s={item} onPress={() => navigation.navigate('SeriesDetail', { seriesId: item.id })} />}
          ListHeaderComponent={error ? <Text style={{ color: '#f87171', marginBottom: 6 }}>{error}</Text> : null}
          ListEmptyComponent={(
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingTop: 50, gap: 10 }}>
              <Ionicons name="layers-outline" size={44} color={COLORS.textMuted} />
              <Text style={{ color: COLORS.text, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>{empty[tab].title}</Text>
              <Text style={{ color: COLORS.textMuted, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{empty[tab].text}</Text>
              {tab !== 'following' && <BigButton style={{ marginTop: 10 }} icon="add" label="Create a series" onPress={() => navigation.navigate('SeriesEdit')} />}
            </View>
          )}
        />
      )}
      {embedded && !!rows?.length && (
        <View style={{ position: 'absolute', right: 16, bottom: 104 }}>{newButton}</View>
      )}
    </ScreenShell>
  );
}
