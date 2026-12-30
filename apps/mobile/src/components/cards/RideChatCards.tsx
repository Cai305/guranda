// Rides inside a chat: a request to book one, a trip someone booked, and a
// trip @ai filled in for you to confirm. The request and trip cards carry only
// an id; everything shown comes from the server.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { getJson, postJson } from '../../screens/hub/ride/useRiderTrip';
import { openRide, RideParams } from '../../screens/hub/ride/rideLinks';

export type RideCard =
  | { kind: 'ask'; askId: string }
  | { kind: 'trip'; rideId: string }
  | { kind: 'draft'; draft: any };

export function decodeRideCard(content: string | null | undefined, fromAi: boolean): RideCard | null {
  if (!content?.startsWith('{') || !content.includes('__ride')) return null;
  try {
    const card = JSON.parse(content);
    if (card.__rideAskCard && typeof card.askId === 'string') return { kind: 'ask', askId: card.askId };
    if (card.__rideCard && typeof card.rideId === 'string') return { kind: 'trip', rideId: card.rideId };
    // Only the server can post as the AI, so a typed-in draft is just text.
    if (card.__rideDraftCard && fromAi && card.dropoff?.address) return { kind: 'draft', draft: card };
  } catch {}
  return null;
}

const LIVE = ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'];
const rand = (n: number) => `R${Number(n).toFixed(2)}`;

/** Fetches a card's facts and keeps them fresh while they can still change. */
function useLive(path: string, changing: (data: any) => boolean) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      const next = await getJson(path);
      if (next) setData(next);
    } catch {}
    setLoading(false);
  }, [path]);
  useEffect(() => { load(); }, [load]);
  const live = !!data && changing(data);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [live, load]);
  return { data, setData, loading, load };
}

function Shell({ title, pickup, dropoff, note, error, status, children }: {
  title: string;
  pickup?: string | null;
  dropoff: string;
  note?: string;
  error?: string | null;
  status?: { label: string; color: string };
  children?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const { COLORS } = theme;
  return (
    <View style={[s.card, { backgroundColor: COLORS.surface, borderColor: COLORS.border }]}>
      <View style={s.head}>
        <View style={s.icon}><Ionicons name="car" size={19} color="#fff" /></View>
        <Text style={[s.title, { color: COLORS.text }]}>{title}</Text>
      </View>
      <View style={s.body}>
        <View style={s.stop}>
          <View style={[s.dot, { backgroundColor: COLORS.text }]} />
          <Text style={[s.address, { color: pickup ? COLORS.text : COLORS.textMuted }]} numberOfLines={2}>{pickup || 'Pickup not chosen yet'}</Text>
        </View>
        <View style={s.stop}>
          <View style={[s.square, { backgroundColor: COLORS.text }]} />
          <Text style={[s.address, { color: COLORS.text }]} numberOfLines={2}>{dropoff}</Text>
        </View>
        {!!note && <Text style={[s.note, { color: COLORS.textMuted }]}>{note}</Text>}
        {!!status && (
          <View style={[s.pill, { backgroundColor: `${status.color}22` }]}>
            <Text style={[s.pillText, { color: status.color }]}>{status.label}</Text>
          </View>
        )}
        {!!error && <Text style={[s.note, { color: COLORS.error }]}>{error}</Text>}
      </View>
      {!!children && <View style={[s.actions, { borderTopColor: COLORS.border }]}>{children}</View>}
    </View>
  );
}

function Action({ label, color, busy, onPress }: { label: string; color?: string; busy?: boolean; onPress: () => void }) {
  const { theme } = useTheme();
  return (
    <Pressable style={s.action} onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={label}>
      {busy ? <ActivityIndicator size="small" color={color ?? theme.COLORS.text} />
        : <Text style={[s.actionText, { color: color ?? theme.COLORS.text }]}>{label}</Text>}
    </Pressable>
  );
}

function Placeholder({ loading }: { loading: boolean }) {
  const { theme } = useTheme();
  return (
    <View style={[s.card, s.empty, { backgroundColor: theme.COLORS.surface, borderColor: theme.COLORS.border }]}>
      {loading ? <ActivityIndicator color={theme.COLORS.textMuted} />
        : <Text style={{ color: theme.COLORS.textMuted, fontSize: 13 }}>This ride card isn't available</Text>}
    </View>
  );
}

const GOOD = '#16A34A';
const WAIT = '#F59E0B';
const BAD = '#EF4444';

function tripStatus(status: string | null | undefined, arrived?: boolean) {
  if (status === 'REQUESTED') return { label: 'Finding a driver', color: WAIT };
  if (status === 'ACCEPTED') return { label: arrived ? 'Driver is here' : 'Driver on the way', color: GOOD };
  if (status === 'IN_PROGRESS') return { label: 'On the trip', color: GOOD };
  if (status === 'COMPLETED') return { label: 'Trip done', color: GOOD };
  if (status === 'CANCELLED') return { label: 'Trip cancelled', color: BAD };
  return undefined;
}

function AskCard({ askId, navigation }: { askId: string; navigation: any }) {
  const { user } = useAuth();
  const { data, setData, loading, load } = useLive(
    `/ride/asks/${askId}`,
    (a) => a.status === 'PENDING' || LIVE.includes(a.rideStatus),
  );
  const [busy, setBusy] = useState<'book' | 'no' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!data) return <Placeholder loading={loading} />;

  const asked = data.askedId === user?.userId;
  const act = async (which: 'book' | 'no' | 'cancel') => {
    setBusy(which);
    setError(null);
    const res = which === 'cancel'
      ? await postJson(`/ride/asks/${askId}/cancel`)
      : await postJson(`/ride/asks/${askId}/respond`, { accept: which === 'book' });
    setBusy(null);
    if (res.ok) setData(res.data);
    else { setError(res.data?.message ?? 'That did not work. Try again.'); load(); }
  };

  const closed: Record<string, { label: string; color: string }> = {
    DECLINED: { label: 'Declined', color: BAD },
    CANCELLED: { label: 'Cancelled', color: '#9CA3AF' },
    EXPIRED: { label: 'Expired', color: '#9CA3AF' },
  };
  const status = closed[data.status]
    ?? (data.status === 'BOOKED' ? tripStatus(data.rideStatus) ?? { label: 'Booked', color: GOOD } : { label: 'Waiting for an answer', color: WAIT });
  const riding = data.status === 'BOOKED' && LIVE.includes(data.rideStatus);

  return (
    <Shell
      title={asked ? `${data.askerName} asked you for a ride` : `You asked ${data.askedName} for a ride`}
      pickup={data.pickupAddress}
      dropoff={data.dropoffAddress}
      note={`${data.rideClassName} · about ${rand(data.fare)}${asked && data.status === 'PENDING' ? ', from your wallet' : ''}`}
      status={status}
      error={error}
    >
      {data.status === 'PENDING' ? (
        asked ? (
          <>
            <Action label="Decline" color={BAD} busy={busy === 'no'} onPress={() => act('no')} />
            <Action label={`Book · ${rand(data.fare)}`} color={GOOD} busy={busy === 'book'} onPress={() => act('book')} />
          </>
        ) : <Action label="Cancel request" color={BAD} busy={busy === 'cancel'} onPress={() => act('cancel')} />
      ) : riding ? <Action label="Follow in Ride" onPress={() => openRide(navigation)} /> : null}
    </Shell>
  );
}

function TripCard({ rideId, navigation }: { rideId: string; navigation: any }) {
  const { user } = useAuth();
  const { data, loading } = useLive(`/ride/trips/${rideId}`, (t) => LIVE.includes(t.status));
  if (!data) return <Placeholder loading={loading} />;
  const mine = data.bookerId === user?.userId;
  return (
    <Shell
      title={mine ? `You booked ${data.passengerName} a ride` : `${data.bookerName} booked you a ride`}
      pickup={data.pickupAddress}
      dropoff={data.dropoffAddress}
      note={mine ? `${rand(data.fare)} from your wallet` : `${data.bookerName} is paying`}
      status={tripStatus(data.status, data.arrived)}
    >
      {LIVE.includes(data.status)
        ? <Action label={mine ? 'Follow in Ride' : 'See your car and start code'} onPress={() => openRide(navigation)} />
        : null}
    </Shell>
  );
}

function DraftCard({ draft, navigation }: { draft: any; navigation: any }) {
  const { user } = useAuth();
  const mine = draft.requesterId === user?.userId;
  const name = draft.person?.name ?? 'them';
  const [fare, setFare] = useState<number | null>(null);
  useEffect(() => {
    if (!mine || !draft.pickup) return;
    getJson(`/ride/fare-estimate?pickupLat=${draft.pickup.lat}&pickupLng=${draft.pickup.lng}&dropoffLat=${draft.dropoff.lat}&dropoffLng=${draft.dropoff.lng}`)
      .then((est) => setFare(est?.options?.find((o: any) => o.id === draft.rideClass)?.fare ?? null))
      .catch(() => {});
  }, [mine]);

  const open: RideParams = {
    intent: draft.mode, person: draft.person ?? undefined, pickup: draft.pickup ?? undefined,
    dropoff: draft.dropoff, rideClass: draft.rideClass,
  };
  const title = !mine ? 'Ride suggestion'
    : draft.mode === 'for' ? `Ride for ${name}` : draft.mode === 'ask' ? `Ask ${name} for a ride` : 'Your ride';

  return (
    <Shell
      title={title}
      pickup={draft.pickup?.address ?? (draft.mode === 'for' ? null : 'Current location')}
      dropoff={draft.dropoff.address}
      note={!mine ? 'Only the person who asked can book this.'
        : `Nothing is booked yet${fare !== null ? ` · about ${rand(fare)}` : ''}`}
    >
      {mine ? <Action label={draft.mode === 'ask' ? 'Review and send' : 'Review and book'} color={GOOD} onPress={() => openRide(navigation, open)} /> : null}
    </Shell>
  );
}

export default function RideChatCard({ card, navigation }: { card: RideCard; navigation: any }) {
  if (card.kind === 'ask') return <AskCard askId={card.askId} navigation={navigation} />;
  if (card.kind === 'trip') return <TripCard rideId={card.rideId} navigation={navigation} />;
  return <DraftCard draft={card.draft} navigation={navigation} />;
}

const s = StyleSheet.create({
  card: { width: 270, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  empty: { padding: 16, alignItems: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 12 },
  icon: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 14, fontWeight: '800' },
  body: { padding: 12, gap: 6 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  square: { width: 8, height: 8 },
  address: { flex: 1, fontSize: 13 },
  note: { fontSize: 12 },
  pill: { alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  actions: { flexDirection: 'row', borderTopWidth: 1 },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
  actionText: { fontSize: 13, fontWeight: '800' },
});
