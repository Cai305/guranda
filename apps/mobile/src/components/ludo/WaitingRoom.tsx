import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { LUDO_MODES, LUDO_VARIANTS, LudoGameDto } from '@mxit2/types';
import { fetchApi } from '../../utils/api';
import { Avatar, Coin, GlossyButton, Sheet } from './ui';
import { FONT, LUDO, SEAT_TONES } from './ludoStyle';

interface Friend {
  user: { id: string; username: string; profile?: { displayName?: string | null; avatarUrl?: string | null } | null };
}

/** A private room before the host starts it. */
export default function WaitingRoom({ game, myUserId, onStart, onLeave }: {
  game: LudoGameDto;
  myUserId: string;
  onStart: () => void;
  onLeave: () => void;
}) {
  const isHost = game.createdById === myUserId;
  const seated = LUDO_MODES[game.mode].teams.flat().sort((a, b) => a - b).map((i) => game.seats[i]);
  const empty = seated.filter((s) => !s.userId).length;
  const needsFriends = game.entryFee > 0 && empty > 0;
  const [copied, setCopied] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [sent, setSent] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!inviting || friends) return;
    fetchApi('/friends', { headers: { 'Cache-Control': 'no-cache' } })
      .then((r) => (r.ok ? r.json() : []))
      .then(setFriends)
      .catch(() => setFriends([]));
  }, [inviting]);

  const share = async () => {
    const message = `Play Ludo with me on Guranda. Open Ludo, tap "With friends" and enter the code ${game.roomCode}`;
    if (Platform.OS !== 'web') {
      await Share.share({ message }).catch(() => {});
      return;
    }
    await Clipboard.setStringAsync(message).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const invite = async (id: string) => {
    setSent((s) => ({ ...s, [id]: 'Sending' }));
    const res = await fetchApi(`/ludo/${game.id}/invite`, { method: 'POST', body: JSON.stringify({ userId: id }) }).catch(() => null);
    setSent((s) => ({ ...s, [id]: res?.ok ? 'Invited' : 'Try again' }));
  };

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Text style={styles.heading}>Room code</Text>
      <View style={styles.code} accessibilityLabel={`Room code ${game.roomCode}`}>
        {(game.roomCode ?? '').split('').map((letter, i) => (
          <View key={i} style={styles.letter}>
            <Text style={styles.letterText}>{letter}</Text>
          </View>
        ))}
      </View>
      <View style={styles.chips}>
        <Text style={styles.chip}>{LUDO_MODES[game.mode].label}</Text>
        <Text style={styles.chip}>{LUDO_VARIANTS[game.variant].label}</Text>
        <View style={styles.feeChip}>
          <Coin size={15} />
          <Text style={styles.chipText}>{game.entryFee || 'Free'}</Text>
        </View>
      </View>

      <View style={styles.seats}>
        {seated.map((s) => (
          <View key={s.seatIndex} style={[styles.seat, { borderColor: SEAT_TONES[s.seatIndex].base }]}>
            {s.userId ? (
              <Avatar uri={s.avatarUrl} name={s.displayName} size={54} tone={SEAT_TONES[s.seatIndex]} />
            ) : (
              <View style={styles.vacant}>
                <Ionicons name="person-add" size={24} color="rgba(255,255,255,0.6)" />
              </View>
            )}
            <Text style={styles.seatName} numberOfLines={1}>
              {s.userId ? (s.userId === myUserId ? 'You' : s.displayName) : 'Waiting…'}
            </Text>
          </View>
        ))}
      </View>

      <View style={styles.buttons}>
        <GlossyButton tone="blue" icon={copied ? 'checkmark' : 'share-social'} label={copied ? 'Copied' : 'Share the code'} onPress={share} />
        <GlossyButton tone="pink" icon="person-add" label="Invite friends" onPress={() => setInviting(true)} />
        {isHost ? (
          <GlossyButton
            big
            tone="green"
            icon="play"
            label={empty ? 'Start with bots' : 'Start game'}
            sub={needsFriends ? 'Coin rooms need every seat filled' : undefined}
            disabled={needsFriends}
            onPress={onStart}
          />
        ) : (
          <Text style={styles.wait}>Waiting for the host to start…</Text>
        )}
        <GlossyButton small tone="slate" label={isHost ? 'Close room' : 'Leave room'} onPress={onLeave} />
      </View>

      <Sheet visible={inviting} title="Invite friends" onClose={() => setInviting(false)}>
        {!friends && <Text style={styles.wait}>Loading…</Text>}
        {friends?.length === 0 && <Text style={styles.wait}>No friends added yet. Share the code instead.</Text>}
        {friends?.map(({ user }) => {
          const name = user.profile?.displayName || user.username;
          return (
            <View key={user.id} style={styles.friend}>
              <Avatar uri={user.profile?.avatarUrl} name={name} size={40} tone={SEAT_TONES[3]} />
              <Text style={styles.friendName} numberOfLines={1}>{name}</Text>
              <GlossyButton
                small
                tone={sent[user.id] === 'Invited' ? 'slate' : 'green'}
                label={sent[user.id] ?? 'Invite'}
                disabled={sent[user.id] === 'Invited' || sent[user.id] === 'Sending'}
                onPress={() => invite(user.id)}
              />
            </View>
          );
        })}
      </Sheet>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 22, gap: 16 },
  heading: { color: LUDO.textSoft, fontFamily: FONT.bold, fontSize: 14 },
  code: { flexDirection: 'row', gap: 6 },
  letter: { width: 44, height: 56, borderRadius: 12, backgroundColor: '#FFF', alignItems: 'center', justifyContent: 'center', borderBottomWidth: 5, borderColor: '#B9A8F0' },
  letterText: { color: LUDO.ink, fontFamily: FONT.black, fontSize: 26 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { color: '#FFF', fontFamily: FONT.bold, fontSize: 12, backgroundColor: LUDO.panelSoft, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5, overflow: 'hidden' },
  feeChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: LUDO.panelSoft, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { color: '#FFF', fontFamily: FONT.bold, fontSize: 12 },
  seats: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, maxWidth: 400 },
  seat: { width: 76, alignItems: 'center', gap: 6, borderWidth: 3, borderRadius: 20, paddingVertical: 12, backgroundColor: 'rgba(8,4,40,0.4)' },
  vacant: { width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.45)', alignItems: 'center', justifyContent: 'center' },
  seatName: { color: '#FFF', fontFamily: FONT.bold, fontSize: 12, paddingHorizontal: 4 },
  buttons: { width: '100%', maxWidth: 360, gap: 10 },
  wait: { color: LUDO.textSoft, fontFamily: FONT.semi, textAlign: 'center', paddingVertical: 8 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  friendName: { flex: 1, color: '#FFF', fontFamily: FONT.bold, fontSize: 14 },
});
