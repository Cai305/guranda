import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useTheme } from '../../context/ThemeContext';
import { ModeratingRoom, getModerating } from '../../data/platformApi';
import { toLiveStream } from '../../data/liveApi';
import { ScreenShell, Card, TypeBadge, Centered } from './kit';

// "Lives you look after": live rooms where the signed-in user is a moderator
// (named by the host, or a member of the host's platform team).
export default function ModeratingScreen({ navigation }: any) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  const [rooms, setRooms] = useState<ModeratingRoom[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try { setError(''); setRooms(await getModerating()); } catch (e: any) { setError(e?.message || 'Could not load your lives.'); setRooms((r) => r ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const open = (r: ModeratingRoom) => {
    const stream = toLiveStream({
      id: r.id, roomName: r.roomName, title: r.title, categoryId: r.categoryId, hostId: r.hostId,
      isLive: true, startedAt: r.startedAt, liveType: r.liveType,
      host: { id: r.hostId, username: r.hostUsername, profile: { displayName: r.hostName } },
    });
    navigation.navigate('LiveViewer', { stream, streams: [stream], initialIndex: 0 });
  };

  return (
    <ScreenShell title="Lives you look after" onBack={() => navigation.goBack()}>
      {rooms === null ? (
        <Centered><ActivityIndicator color={COLORS.primary} /></Centered>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 12, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={refreshing} tintColor={COLORS.primary} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        >
          {!!error && <Text style={{ color: '#f87171', textAlign: 'center' }}>{error}</Text>}
          {rooms.length === 0 ? (
            <Centered>
              <Ionicons name="shield-checkmark-outline" size={44} color={COLORS.textMuted} />
              <Text style={{ color: COLORS.text, fontSize: 18, fontWeight: '800' }}>Nothing live right now</Text>
              <Text style={{ color: COLORS.textMuted, textAlign: 'center', lineHeight: 21 }}>
                When a host you help goes live, it shows up here so you can step in. Pull down to refresh.
              </Text>
            </Centered>
          ) : (
            rooms.map((r) => (
              <TouchableOpacity key={r.id} activeOpacity={0.85} onPress={() => open(r)}>
                <Card style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ backgroundColor: '#e5484d', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900' }}>LIVE</Text>
                    </View>
                    <TypeBadge type={r.liveType} small />
                  </View>
                  <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: '800' }}>{r.title}</Text>
                  <Text style={{ color: COLORS.textMuted, fontSize: 13 }}>Hosted by {r.hostName}. Tap to join as a moderator.</Text>
                </Card>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </ScreenShell>
  );
}
