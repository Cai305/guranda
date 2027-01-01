import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import type { Socket } from 'socket.io-client';
import { gameSocket } from '../../../services/gameSocket';
import { useTheme } from '../../../context/ThemeContext';
import { useThemedStyles } from '../../../theme/useThemedStyles';
import { useAuth } from '../../../context/AuthContext';
import SessionHeaderActions from '../../../components/SessionHeaderActions';

type Difficulty = 'easy' | 'medium' | 'hard';
const DIFFICULTIES: { key: Difficulty; label: string }[] = [
  { key: 'easy', label: 'Easy' },
  { key: 'medium', label: 'Medium' },
  { key: 'hard', label: 'Hard' },
];
// 0 is a single game, the normal way to play; the others keep dealing games.
const TARGET_SCORES = [{ score: 0, label: '1 game' }, { score: 11, label: 'To 11' }, { score: 21, label: 'To 21' }, { score: 31, label: 'To 31' }];
const TABLES = [
  { key: 'duel', label: '1 vs 1', players: 2, teams: false, deal: '10 cards each, then 10 more. Two deals.' },
  { key: 'three', label: '3 players', players: 3, teams: false, deal: '13 cards each and 1 on the table. One deal.' },
  { key: 'four', label: '4 players', players: 4, teams: false, deal: '10 cards each, everyone for themselves. One deal.' },
  { key: 'teams', label: '2 vs 2', players: 4, teams: true, deal: '10 cards each. Your partner sits across. One deal.' },
];

export default function CassinoLobbyScreen({ navigation }: any) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [targetScore, setTargetScore] = useState(0);
  const [tableKey, setTableKey] = useState('duel');
  const table = TABLES.find((t) => t.key === tableKey)!;
  const [startingAI, setStartingAI] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const sock = gameSocket('cards');
    setSocket(sock);
    sock.on('game_created', (data: { gameId: string }) => {
      setStartingAI(false);
      navigation.navigate('CassinoGame', { gameId: data.gameId });
    });
    sock.on('match_found', (data: { gameId: string }) => {
      setSearching(false);
      navigation.navigate('CassinoGame', { gameId: data.gameId });
    });
    return () => { sock.disconnect(); };
  }, [navigation]);

  const displayName = user?.displayName || user?.username || 'Player';
  const busy = startingAI || searching;

  const playVsAI = () => {
    if (!socket || !user || busy) return;
    setStartingAI(true);
    socket.emit('start_ai_game', {
      mode: 'CASSINO',
      userId: user.userId,
      displayName,
      difficulty,
      cassinoMode: table.teams ? 'TWO_V_TWO' : table.players === 2 ? 'ONE_V_ONE' : 'FFA',
      players: table.players,
      targetScore,
    });
  };

  const findOnline = () => {
    if (!socket || !user || busy) return;
    setSearching(true);
    socket.emit('join_queue', { mode: 'CASSINO', userId: user.userId, displayName });
  };

  const cancelSearch = () => {
    socket?.emit('leave_queue');
    setSearching(false);
  };

  const playOffline = () => {
    navigation.navigate('CassinoGame', { offline: true, difficulty, targetScore, players: table.players, teams: table.teams });
  };

  const { theme } = useTheme();
  const { COLORS, TYPOGRAPHY, GRADIENTS } = theme;

  const styles = useThemedStyles(({ COLORS, TYPOGRAPHY, RADIUS, SPACING }) => ({
    root: { flex: 1, backgroundColor: COLORS.background },
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md,
    },
    content: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 100 },
    rules: {
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      borderRadius: RADIUS.md, padding: SPACING.md, gap: 4,
    },
    rule: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18 },
    ruleStrong: { color: COLORS.text, fontWeight: '700', fontSize: 13 },
    sectionLabel: { ...TYPOGRAPHY.label, marginBottom: 4 },
    chipRow: { flexDirection: 'row', gap: SPACING.sm, flexWrap: 'wrap' },
    chip: {
      flex: 1, minWidth: 60, paddingVertical: 10, borderRadius: RADIUS.pill,
      backgroundColor: COLORS.glass, borderWidth: 1, borderColor: COLORS.glassBorder,
      alignItems: 'center',
    },
    chipActive: { backgroundColor: COLORS.gold, borderColor: COLORS.gold },
    chipText: { color: COLORS.textMuted, fontWeight: '700', fontSize: 13 },
    chipTextActive: { color: '#1E0A38' },
    primaryBtn: { borderRadius: RADIUS.pill, overflow: 'hidden', marginTop: SPACING.sm },
    primaryBtnGrad: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      paddingVertical: 16,
    },
    primaryBtnText: { color: '#1E0A38', fontWeight: '800', fontSize: 15 },
    secondaryBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
      paddingVertical: 16, borderRadius: RADIUS.pill,
      borderWidth: 1, borderColor: COLORS.primary,
    },
    secondaryBtnActive: { opacity: 0.8 },
    secondaryBtnText: { color: COLORS.primary, fontWeight: '700', fontSize: 14 },
    tertiaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10 },
    tertiaryBtnText: { color: COLORS.textMuted, fontWeight: '600', fontSize: 13 },
  }));

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <SessionHeaderActions
          navigation={navigation}
          session={{
            id: 'cassino',
            label: 'Cassino',
            icon: 'grid',
            gradient: GRADIENTS.golden,
            route: { name: 'CassinoLobby' },
          }}
        />
        <Text style={TYPOGRAPHY.h2}>Cassino</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sectionLabel}>Table</Text>
        <View style={styles.chipRow}>
          {TABLES.map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[styles.chip, tableKey === t.key && styles.chipActive]}
              onPress={() => setTableKey(t.key)}
            >
              <Text style={[styles.chipText, tableKey === t.key && styles.chipTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.rules}>
          <Text style={styles.ruleStrong}>{table.deal}</Text>
          <Text style={styles.rule}>The loser of the last game starts; the first game is tossed.</Text>
          <Text style={styles.rule}>You can take the top card of an opponent's pile.</Text>
          <Text style={styles.rule}>With a build on the table you cannot just throw a card.</Text>
          <Text style={styles.rule}>Points: most cards 2, 10♦ 2, each ace 1, 2♠ 1, five or more spades 1.</Text>
          <Text style={styles.rule}>Also called Top 10: 40 cards, ace to 10. A gold dot marks a card that scores on its own.</Text>
        </View>

        <Text style={styles.sectionLabel}>Match</Text>
        <View style={styles.chipRow}>
          {TARGET_SCORES.map(({ score, label }) => (
            <TouchableOpacity
              key={score}
              style={[styles.chip, targetScore === score && styles.chipActive]}
              onPress={() => setTargetScore(score)}
            >
              <Text style={[styles.chipText, targetScore === score && styles.chipTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={styles.sectionLabel}>AI Difficulty</Text>
        <View style={styles.chipRow}>
          {DIFFICULTIES.map((d) => (
            <TouchableOpacity
              key={d.key}
              style={[styles.chip, difficulty === d.key && styles.chipActive]}
              onPress={() => setDifficulty(d.key)}
            >
              <Text style={[styles.chipText, difficulty === d.key && styles.chipTextActive]}>{d.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity style={styles.primaryBtn} onPress={playVsAI} disabled={busy}>
          <LinearGradient colors={GRADIENTS.golden} style={styles.primaryBtnGrad}>
            {startingAI ? <ActivityIndicator color="#1E0A38" /> : (
              <>
                <Ionicons name="hardware-chip" size={18} color="#1E0A38" />
                <Text style={styles.primaryBtnText}>Play vs bots ({table.label})</Text>
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryBtn, searching && styles.secondaryBtnActive]}
          onPress={searching ? cancelSearch : findOnline}
          disabled={startingAI}
        >
          {searching ? (
            <>
              <ActivityIndicator color={COLORS.primary} size="small" />
              <Text style={styles.secondaryBtnText}>Searching… tap to cancel</Text>
            </>
          ) : (
            <>
              <Ionicons name="globe-outline" size={18} color={COLORS.primary} />
              <Text style={styles.secondaryBtnText}>Find Online Match (1v1)</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.tertiaryBtn} onPress={() => navigation.popTo('CardsHome')}>
          <Ionicons name="people" size={16} color={COLORS.textMuted} />
          <Text style={styles.tertiaryBtnText}>Play friends in a room</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.tertiaryBtn} onPress={playOffline}>
          <Ionicons name="airplane" size={16} color={COLORS.textMuted} />
          <Text style={styles.tertiaryBtnText}>Offline practice (no network)</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}
