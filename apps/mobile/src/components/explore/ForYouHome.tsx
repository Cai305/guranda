import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { FeedView } from '../../screens/discover/ImmersiveFeedScreen';

// Explore's front door: straight into one endless, full-screen stream that
// mixes long videos, short videos, photos, live streams, challenges, Sync
// clips, events and the occasional ad, one swipe at a time. The tabs on top
// jump to the dedicated places; the grid button opens the classic Explore
// list (search, filters, posts and challenges as cards).

const STRIP_H = 46;

export default function ForYouHome({ navigation, onBrowse }: { navigation: any; onBrowse: () => void }) {
  const insets = useSafeAreaInsets();
  const top = insets.top;

  const tabs: { label: string; active?: boolean; onPress?: () => void }[] = [
    { label: 'For You', active: true },
    { label: 'Live', onPress: () => navigation.navigate('Live') },
    { label: 'Challenges', onPress: () => navigation.navigate('ChallengesFeed') },
    { label: 'Series', onPress: () => navigation.navigate('SeriesHome') },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <FeedView navigation={navigation} embedded forYou topInset={top + STRIP_H} />
      <LinearGradient
        colors={['rgba(0,0,0,0.65)', 'rgba(0,0,0,0)']}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: top + STRIP_H + 18 }}
        pointerEvents="none"
      />
      <View
        pointerEvents="box-none"
        style={{ position: 'absolute', top, left: 0, right: 0, height: STRIP_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}
      >
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2 }} accessibilityRole="tablist">
          {tabs.map((t) => (
            <TouchableOpacity
              key={t.label}
              onPress={t.onPress}
              disabled={t.active}
              accessibilityRole="tab"
              accessibilityState={{ selected: !!t.active }}
              hitSlop={{ top: 6, bottom: 6 }}
              style={{ paddingHorizontal: 9, height: 40, justifyContent: 'center' }}
            >
              <Text style={{ color: '#fff', opacity: t.active ? 1 : 0.72, fontSize: t.active ? 17 : 15, fontWeight: t.active ? '800' : '700', textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 }}>
                {t.label}
              </Text>
              {t.active && <View style={{ position: 'absolute', left: 9, right: 9, bottom: 3, height: 3, borderRadius: 2, backgroundColor: '#fff' }} />}
            </TouchableOpacity>
          ))}
        </View>
        <TouchableOpacity onPress={onBrowse} accessibilityLabel="Search Explore" hitSlop={8} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="search" size={22} color="#fff" />
        </TouchableOpacity>
        <TouchableOpacity onPress={onBrowse} accessibilityLabel="Open the Explore list" hitSlop={8} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="grid" size={20} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
}
