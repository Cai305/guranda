import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../context/AuthContext';
import { fetchApi } from '../../utils/api';
import { CC } from '../../components/chess/GameParts';
import { CATEGORY_META } from '../../components/chess/chessKit';

type Cat = 'bullet' | 'blitz' | 'rapid';
interface Row {
  rank: number; userId: string; username: string; displayName: string; avatarUrl: string | null;
  rating: number; games: number; wins: number; losses: number; draws: number;
}

export default function ChessLeaderboardScreen({ navigation }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [cat, setCat] = useState<Cat>('blitz');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback((c: Cat) => {
    setRows(null);
    setError(false);
    fetchApi(`/chess/leaderboard?category=${c}`, { headers: { 'Cache-Control': 'no-cache' } })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((j) => setRows(Array.isArray(j) ? j : []))
      .catch(() => { setRows([]); setError(true); });
  }, []);
  useFocusEffect(useCallback(() => { load(cat); }, [load, cat]));

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top }}>
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 }}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={CC.text} />
        </TouchableOpacity>
        <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20 }}>Leaderboard</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, marginBottom: 8 }}>
        {(['bullet', 'blitz', 'rapid'] as Cat[]).map((c) => {
          const on = c === cat;
          return (
            <TouchableOpacity
              key={c}
              onPress={() => setCat(c)}
              style={{ flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 6, backgroundColor: on ? '#4B4845' : CC.panel, borderBottomWidth: 3, borderBottomColor: on ? CC.green : 'transparent' }}
            >
              <Ionicons name={CATEGORY_META[c].icon as any} size={15} color={CATEGORY_META[c].color} />
              <Text style={{ color: on ? CC.text : CC.muted, fontWeight: '800' }}>{CATEGORY_META[c].label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {rows === null ? (
        <ActivityIndicator color={CC.green} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.userId}
          contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
          ListEmptyComponent={
            <Text style={{ color: CC.muted, textAlign: 'center', marginTop: 40, paddingHorizontal: 30 }}>
              {error ? 'Could not load the leaderboard.' : `No rated ${CATEGORY_META[cat].label.toLowerCase()} games yet. Be the first on the board.`}
            </Text>
          }
          renderItem={({ item }) => {
            const me = item.userId === user?.userId;
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11, backgroundColor: me ? '#3C4A2B' : 'transparent', borderBottomWidth: 1, borderBottomColor: CC.line }}>
                <Text style={{ width: 28, color: item.rank <= 3 ? CC.gold : CC.muted, fontWeight: '900', fontSize: 16, textAlign: 'center' }}>{item.rank}</Text>
                <View style={{ width: 40, height: 40, borderRadius: 4, backgroundColor: '#4B4845', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                  {item.avatarUrl ? <Image source={{ uri: item.avatarUrl }} style={{ width: 40, height: 40 }} /> : <Text style={{ color: '#fff', fontWeight: '800' }}>{item.displayName.slice(0, 1).toUpperCase()}</Text>}
                </View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: CC.text, fontWeight: '800', fontSize: 15 }}>{item.displayName}{me ? ' (you)' : ''}</Text>
                  <Text style={{ color: CC.muted, fontSize: 12 }}>{item.games} games · {item.wins}W {item.draws}D {item.losses}L</Text>
                </View>
                <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20 }}>{item.rating}</Text>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}
