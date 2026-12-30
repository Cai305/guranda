// The end of a trip: what it cost, a rating and an optional tip.
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { postJson } from './useRiderTrip';
import { useAuth } from '../../../context/AuthContext';
import {
  BigButton, ListRow, Notice, PersonFace, Place, Stars, clock, kmText, money, personName, useRidePalette,
} from './rideUi';

const COMPLIMENTS = ['Great conversation', 'Clean car', 'Smooth driving', 'Knew the way', 'Friendly'];
const TIPS = [5, 10, 20, 50];

export default function RideReceipt({
  receipt, topInset, bottomInset, onClose, onBookAgain,
}: {
  receipt: any;
  topInset: number;
  bottomInset: number;
  onClose: () => void;
  onBookAgain: (place: Place) => void;
}) {
  const p = useRidePalette();
  const [stars, setStars] = useState<number>(receipt.riderRating ?? 0);
  const [praise, setPraise] = useState<string[]>(receipt.compliments ?? []);
  const [tip, setTip] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const rated = receipt.riderRating != null;
  const tipped = receipt.tip > 0;
  const driverName = personName(receipt.driver, 'your driver');
  // Whoever booked for someone else paid; only they can add a tip.
  const me = useAuth().user?.userId;
  const paidByOther = receipt.passengerId === me ? personName(receipt.rider, 'someone else') : null;
  const forFriend = receipt.passengerId && receipt.riderId === me ? personName(receipt.passenger, 'your friend') : null;

  const finish = async () => {
    setBusy(true);
    setNotice(null);
    if (!rated && stars) {
      const { ok, data } = await postJson(`/ride/rider/rate/${receipt.id}`, { rating: stars, compliments: praise });
      if (!ok) { setBusy(false); setNotice(data?.message ?? 'Could not save your rating.'); return; }
    }
    if (!tipped && tip) {
      const { ok, data } = await postJson(`/ride/rider/tip/${receipt.id}`, { amount: tip });
      if (!ok) { setBusy(false); setTip(0); setNotice(data?.message ?? 'Could not send the tip.'); return; }
    }
    setBusy(false);
    onClose();
  };

  const line = (label: string, value: string, strong = false) => (
    <View style={styles.line}>
      <Text style={{ color: strong ? p.ink : p.muted, fontSize: strong ? 17 : 14, fontWeight: strong ? '800' : '500' }}>{label}</Text>
      <Text style={{ color: p.ink, fontSize: strong ? 17 : 14, fontWeight: strong ? '800' : '600', fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
  );

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: p.paper, paddingTop: topInset, paddingBottom: bottomInset }]}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={[styles.title, { color: p.ink }]}>{rated ? 'Trip receipt' : "You've arrived"}</Text>
        <Text style={{ color: p.muted, marginBottom: 14 }}>
          {new Date(receipt.createdAt).toLocaleDateString()}
          {receipt.completedAt ? ` · ${clock(new Date(receipt.completedAt))}` : ''} · {receipt.rideClassName}
        </Text>

        <Notice text={notice} onClose={() => setNotice(null)} />

        <ListRow icon="location" title={receipt.pickupAddress ?? 'Pickup'} sub="From" />
        <ListRow
          icon="flag"
          title={receipt.dropoffAddress ?? 'Destination'}
          sub={[receipt.distanceKm != null ? kmText(receipt.distanceKm) : null, receipt.durationMinutes ? `${receipt.durationMinutes} min` : null].filter(Boolean).join(' · ')}
        />

        <View style={[styles.box, { backgroundColor: p.card }]}>
          {line('Base fare', money(receipt.breakdown?.base))}
          {line('Distance', money(receipt.breakdown?.distance))}
          {(tipped || tip > 0) && line('Tip', money(tipped ? receipt.tip : tip))}
          <View style={{ height: 1, backgroundColor: p.line, marginVertical: 6 }} />
          {line(paidByOther ? `Paid by ${paidByOther}` : forFriend ? `Total for ${forFriend}'s ride` : 'Total from your wallet', money(receipt.fare + (tipped ? receipt.tip : tip)), true)}
        </View>

        <View style={styles.who}>
          <PersonFace person={receipt.driver} size={60} />
          <Text style={[styles.question, { color: p.ink }]}>{rated ? `You rated ${driverName}` : `How was your trip with ${driverName}?`}</Text>
          <Stars value={stars} onChange={rated ? undefined : setStars} />
        </View>

        {stars >= 4 && (
          <View style={styles.chips}>
            {COMPLIMENTS.filter((c) => !rated || praise.includes(c)).map((c) => {
              const on = praise.includes(c);
              return (
                <Pressable
                  key={c}
                  disabled={rated}
                  onPress={() => setPraise((list) => (on ? list.filter((x) => x !== c) : [...list, c]))}
                  style={[styles.chip, { backgroundColor: on ? p.ink : p.card }]}
                >
                  <Text style={{ color: on ? p.paper : p.ink, fontWeight: '600', fontSize: 13 }}>{c}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {!tipped && !paidByOther && (
          <>
            <Text style={[styles.question, { color: p.ink }]}>Add a tip</Text>
            <View style={styles.chips}>
              {TIPS.map((amount) => (
                <Pressable
                  key={amount}
                  onPress={() => setTip(tip === amount ? 0 : amount)}
                  accessibilityLabel={`Tip R${amount}`}
                  style={[styles.tip, { backgroundColor: tip === amount ? p.ink : p.card }]}
                >
                  <Text style={{ color: tip === amount ? p.paper : p.ink, fontWeight: '800' }}>R{amount}</Text>
                </Pressable>
              ))}
            </View>
          </>
        )}

        <BigButton label={tip ? `Send R${tip} tip and finish` : 'Done'} busy={busy} onPress={finish} style={{ marginTop: 8 }} />
        {rated && (
          <Pressable
            style={styles.again}
            onPress={() => onBookAgain({ lat: receipt.dropoffLat, lng: receipt.dropoffLng, address: receipt.dropoffAddress })}
          >
            <Ionicons name="repeat" size={16} color={p.accent} />
            <Text style={{ color: p.accent, fontWeight: '700' }}>Book this trip again</Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, paddingTop: 10, width: '100%', maxWidth: 560, alignSelf: 'center' },
  title: { fontSize: 28, fontWeight: '800' },
  box: { borderRadius: 14, padding: 14, gap: 6, marginTop: 14 },
  line: { flexDirection: 'row', justifyContent: 'space-between' },
  who: { alignItems: 'center', gap: 8, marginVertical: 18 },
  question: { fontSize: 16, fontWeight: '700', textAlign: 'center', marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginBottom: 14 },
  chip: { borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  tip: { borderRadius: 12, width: 68, paddingVertical: 12, alignItems: 'center' },
  again: { flexDirection: 'row', gap: 6, justifyContent: 'center', alignItems: 'center', paddingVertical: 14 },
});
