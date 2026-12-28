import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ChessGameDto } from '@mxit2/types';
import { useAuth } from '../../context/AuthContext';
import { fetchApi } from '../../utils/api';
import { CC } from '../../components/chess/GameParts';
import { CATEGORY_META, controlLabel } from '../../components/chess/chessKit';

type Row = Omit<ChessGameDto, 'moves'> & { moveCount: number };

export default function ChessHistoryScreen({ navigation }: any) {
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[] | null>(null);

  useFocusEffect(useCallback(() => {
    fetchApi('/chess/history?take=60', { headers: { 'Cache-Control': 'no-cache' } })
      .then((r) => (r.ok ? r.json() : []))
      .then((j) => setRows(Array.isArray(j) ? j : []))
      .catch(() => setRows([]));
  }, []));

  const tally = (rows ?? []).reduce(
    (t, g) => {
      const meWhite = g.whiteId === user?.userId;
      if (g.status === 'draw') t.d += 1;
      else if (g.status === 'aborted') return t;
      else if ((g.status === 'white_won') === meWhite) t.w += 1;
      else t.l += 1;
      return t;
    },
    { w: 0, d: 0, l: 0 },
  );

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top }}>
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 }}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={CC.text} />
        </TouchableOpacity>
        <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20 }}>My games</Text>
      </View>
      {rows === null ? (
        <ActivityIndicator color={CC.green} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(g) => g.id}
          contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
          ListHeaderComponent={
            rows.length > 0 ? (
              <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, marginBottom: 10 }}>
                {[{ l: 'Won', v: tally.w, c: CC.green }, { l: 'Drawn', v: tally.d, c: CC.muted }, { l: 'Lost', v: tally.l, c: CC.red }].map((s) => (
                  <View key={s.l} style={{ flex: 1, backgroundColor: CC.panel, borderRadius: 8, paddingVertical: 10, alignItems: 'center' }}>
                    <Text style={{ color: s.c, fontWeight: '900', fontSize: 22 }}>{s.v}</Text>
                    <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '700' }}>{s.l}</Text>
                  </View>
                ))}
              </View>
            ) : null
          }
          ListEmptyComponent={<Text style={{ color: CC.muted, textAlign: 'center', marginTop: 40 }}>No finished games yet.</Text>}
          renderItem={({ item: g }) => {
            const meWhite = g.whiteId === user?.userId;
            const opp = meWhite ? g.blackPlayer : g.whitePlayer;
            const delta = meWhite ? g.whiteRatingChange : g.blackRatingChange;
            const draw = g.status === 'draw';
            const aborted = g.status === 'aborted';
            const won = !draw && !aborted && (g.status === 'white_won') === meWhite;
            const meta = CATEGORY_META[g.category];
            const color = aborted ? CC.muted : draw ? '#B0AFAB' : won ? CC.green : CC.red;
            const icon = aborted ? 'close' : draw ? 'remove' : won ? 'add' : 'remove';
            return (
              <TouchableOpacity
                onPress={() => navigation.navigate('ChessGame', { gameId: g.id })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: CC.line }}
              >
                <View style={{ width: 30, height: 30, borderRadius: 4, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={icon as any} size={20} color="#fff" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={{ color: CC.text, fontWeight: '800', fontSize: 15 }}>vs {opp?.displayName || 'Opponent'}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
                    <Ionicons name={meta.icon as any} size={12} color={meta.color} />
                    <Text style={{ color: CC.muted, fontSize: 12 }}>
                      {controlLabel(g.timeControl, g.increment)} · {g.rated ? 'Rated' : 'Casual'} · {g.moveCount} moves
                    </Text>
                  </View>
                </View>
                {g.rated && delta != null && !aborted && (
                  <Text style={{ color: delta > 0 ? CC.green : delta < 0 ? CC.red : CC.muted, fontWeight: '900', fontSize: 16 }}>
                    {delta > 0 ? `+${delta}` : delta}
                  </Text>
                )}
              </TouchableOpacity>
            );
          }}
        />
      )}
    </View>
  );
}
