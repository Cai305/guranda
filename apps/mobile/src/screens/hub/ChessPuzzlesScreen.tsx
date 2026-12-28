import React, { useCallback, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CC } from '../../components/chess/GameParts';
import {
  DEFAULT_STATS, PUZZLES, PuzzleStats, THEME_ICON, THEME_LABEL, availableThemes, dailyPuzzle, loadPuzzleStats, todayKey,
} from '../../components/chess/puzzles';

function Stat({ label, value, icon, color }: { label: string; value: string | number; icon: string; color: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: CC.panel, borderRadius: 10, paddingVertical: 12, alignItems: 'center', gap: 2 }}>
      <Ionicons name={icon as any} size={18} color={color} />
      <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20 }}>{value}</Text>
      <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export default function ChessPuzzlesScreen({ navigation }: any) {
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState<PuzzleStats>(DEFAULT_STATS);
  useFocusEffect(useCallback(() => { loadPuzzleStats().then(setStats); }, []));

  const daily = dailyPuzzle();
  const dailyDone = stats.dailyDone === todayKey();
  const themes = availableThemes().filter((t) => t.id !== 'all');
  const successRate = stats.attempts ? Math.round((stats.solved / stats.attempts) * 100) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: CC.bg, paddingTop: insets.top }}>
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 12 }}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityLabel="Back" style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={26} color={CC.text} />
        </TouchableOpacity>
        <Text style={{ color: CC.text, fontWeight: '900', fontSize: 20 }}>Puzzles</Text>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: insets.bottom + 24, gap: 12 }} showsVerticalScrollIndicator={false}>
        <View style={{ backgroundColor: CC.panel, borderRadius: 12, padding: 18, alignItems: 'center' }}>
          <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 }}>PUZZLE RATING</Text>
          <Text style={{ color: CC.text, fontSize: 52, fontWeight: '900', lineHeight: 60 }}>{stats.rating}</Text>
          <Text style={{ color: CC.muted, fontSize: 13 }}>
            {stats.attempts === 0 ? 'Solve a few puzzles to settle your rating' : `${stats.attempts} attempted · ${successRate}% solved first try`}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Stat label="Solved" value={stats.solved} icon="checkmark-circle" color={CC.green} />
          <Stat label="Streak" value={stats.streak} icon="flame" color="#F59E0B" />
          <Stat label="Best streak" value={stats.bestStreak} icon="trophy" color={CC.gold} />
        </View>

        <TouchableOpacity
          onPress={() => navigation.navigate('ChessPuzzle', { theme: 'all' })}
          accessibilityRole="button"
          accessibilityLabel="Start training"
          style={{ minHeight: 64, borderRadius: 10, backgroundColor: CC.green, borderBottomWidth: 5, borderBottomColor: CC.greenDark, alignItems: 'center', justifyContent: 'center' }}
        >
          <Text style={{ color: '#fff', fontWeight: '900', fontSize: 22 }}>Start training</Text>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontWeight: '700', fontSize: 12 }}>Puzzles picked for your rating</Text>
        </TouchableOpacity>

        {daily && (
          <TouchableOpacity
            onPress={() => navigation.navigate('ChessPuzzle', { daily: true })}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: CC.panel, borderRadius: 10, padding: 14, borderLeftWidth: 4, borderLeftColor: dailyDone ? CC.muted : CC.gold }}
          >
            <Ionicons name="calendar" size={26} color={dailyDone ? CC.muted : CC.gold} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: CC.text, fontWeight: '800', fontSize: 16 }}>Daily puzzle</Text>
              <Text style={{ color: CC.muted, fontSize: 13 }}>{THEME_LABEL[daily.theme]} · ≈{daily.rating}</Text>
            </View>
            {dailyDone
              ? <Ionicons name="checkmark-circle" size={24} color={CC.green} />
              : <Ionicons name="chevron-forward" size={20} color={CC.muted} />}
          </TouchableOpacity>
        )}

        <Text style={{ color: CC.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginTop: 6 }}>PRACTISE A THEME</Text>
        <View style={{ backgroundColor: CC.panel, borderRadius: 10, overflow: 'hidden' }}>
          {themes.map((t, i) => (
            <TouchableOpacity
              key={t.id}
              onPress={() => navigation.navigate('ChessPuzzle', { theme: t.id })}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: CC.line }}
            >
              <Ionicons name={THEME_ICON[t.id] as any} size={22} color={CC.green} />
              <Text style={{ flex: 1, color: CC.text, fontWeight: '700', fontSize: 16 }}>{THEME_LABEL[t.id]}</Text>
              <Text style={{ color: CC.muted, fontWeight: '700' }}>{t.count}</Text>
              <Ionicons name="chevron-forward" size={18} color={CC.muted} />
            </TouchableOpacity>
          ))}
        </View>

        <Text style={{ color: CC.muted, fontSize: 12, textAlign: 'center', paddingHorizontal: 20, marginTop: 6 }}>
          {PUZZLES.length} puzzles generated from engine self-play. Each has one clearly best move. Difficulty is estimated from how deep the engine had to search.
        </Text>
      </ScrollView>
    </View>
  );
}
