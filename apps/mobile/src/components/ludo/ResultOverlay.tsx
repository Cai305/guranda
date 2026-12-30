import React, { useEffect, useRef } from 'react';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LUDO_MODES, LudoGameDto, LUDO_MAX_MISSED } from '@mxit2/types';
import Backdrop from './Backdrop';
import Confetti from './Confetti';
import { Avatar, Coin, GlossyButton } from './ui';
import { FONT, LUDO, NATIVE_DRIVER, SEAT_TONES } from './ludoStyle';

const PLACE_NAMES = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export default function ResultOverlay({ game, myUserId, rematch, onRematch, onLobby }: {
  game: LudoGameDto;
  myUserId: string;
  rematch: { votes: string[]; needed: number } | null;
  onRematch: () => void;
  onLobby: () => void;
}) {
  const { teams } = LUDO_MODES[game.mode];
  const mine = game.seats.find((s) => s.userId === myUserId && !s.forfeited);
  const reward = game.rewards?.[myUserId];
  const cancelled = game.status === 'cancelled';
  const won = reward?.place === 1;
  const own = game.seats.find((s) => s.userId === myUserId);
  const dropped = !!own?.forfeited && (game.missedTurns?.[own.seatIndex] ?? 0) >= LUDO_MAX_MISSED;
  const pop = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(pop, { toValue: 1, speed: 9, bounciness: 12, useNativeDriver: NATIVE_DRIVER }).start();
  }, []);

  const title = cancelled ? 'Game closed'
    : won ? 'You win!'
    : reward ? `You came ${PLACE_NAMES[reward.place - 1]}`
    : 'Match over';
  const voted = !!rematch?.votes.includes(myUserId);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Backdrop quiet />
      {won && <Confetti />}
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.body}>
          <Animated.View style={{ alignItems: 'center', transform: [{ scale: pop }] }}>
            <View style={[styles.trophy, { backgroundColor: won ? LUDO.gold : '#7C6BD9' }]}>
              <Ionicons name={cancelled ? 'close' : won ? 'trophy' : 'ribbon'} size={62} color={won ? '#8A5200' : '#FFF'} />
            </View>
            <Text style={styles.title}>{title}</Text>
          </Animated.View>
          {dropped && <Text style={styles.note}>You missed {LUDO_MAX_MISSED} turns, so you were dropped from the game.</Text>}

          {reward && (
            <View style={styles.earned}>
              <View style={styles.earnedItem}>
                <Coin size={22} />
                <Text style={styles.earnedText}>+{reward.coins}</Text>
              </View>
              <View style={styles.earnedItem}>
                <Ionicons name="flash" size={20} color="#7CFFB2" />
                <Text style={styles.earnedText}>+{reward.xp} XP</Text>
              </View>
            </View>
          )}

          {!cancelled && (
            <View style={styles.table}>
              {game.ranking.map((team, at) => {
                const seats = teams[team].map((i) => game.seats[i]).filter((s) => s.userId || s.isAI);
                if (!seats.length) return null;
                const isMine = !!mine && teams[team].includes(mine.seatIndex);
                return (
                  <View key={team} style={[styles.row, at === 0 && styles.rowFirst, isMine && styles.rowMine]}>
                    <Text style={styles.medal}>{['🥇', '🥈', '🥉'][at] ?? PLACE_NAMES[at]}</Text>
                    <View style={styles.faces}>
                      {seats.map((s) => (
                        <Avatar key={s.seatIndex} uri={s.avatarUrl} name={s.displayName} size={34} tone={SEAT_TONES[s.seatIndex]} />
                      ))}
                    </View>
                    <Text style={styles.names} numberOfLines={2}>
                      {seats.map((s) => (s.userId === myUserId ? 'You' : s.displayName)).join(' & ')}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          <View style={styles.buttons}>
            {mine && !cancelled && (
              <GlossyButton
                big
                tone="green"
                icon="refresh"
                label={voted ? `Waiting ${rematch!.votes.length}/${rematch!.needed}` : rematch?.votes.length ? 'Accept rematch' : 'Play again'}
                disabled={voted}
                onPress={onRematch}
              />
            )}
            <GlossyButton tone="violet" icon="home" label="Ludo lobby" onPress={onLobby} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { color: LUDO.textSoft, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 22, gap: 18 },
  trophy: { width: 124, height: 124, borderRadius: 62, alignItems: 'center', justifyContent: 'center', borderWidth: 6, borderColor: '#FFF', boxShadow: '0px 10px 36px rgba(0,0,0,0.45)' },
  title: { color: '#FFF', fontFamily: FONT.black, fontSize: 36, marginTop: 12, textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.4)', textShadowOffset: { width: 0, height: 4 }, textShadowRadius: 0 },
  earned: { flexDirection: 'row', gap: 12 },
  earnedItem: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(8,4,40,0.5)', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, borderWidth: 1.5, borderColor: LUDO.panelLine },
  earnedText: { color: '#FFF', fontFamily: FONT.black, fontSize: 18 },
  table: { width: '100%', maxWidth: 380, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(8,4,40,0.42)', borderRadius: 18, padding: 10, borderWidth: 2, borderColor: 'transparent' },
  rowFirst: { borderColor: LUDO.gold, backgroundColor: 'rgba(255,210,63,0.2)' },
  rowMine: { borderColor: '#FFF' },
  medal: { width: 34, textAlign: 'center', fontSize: 22, color: '#FFF', fontFamily: FONT.black },
  faces: { flexDirection: 'row', gap: 4 },
  names: { flex: 1, color: '#FFF', fontFamily: FONT.bold, fontSize: 15 },
  buttons: { width: '100%', maxWidth: 380, gap: 10 },
});
